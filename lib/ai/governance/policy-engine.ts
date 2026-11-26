import type { SupabaseClient } from '@supabase/supabase-js'
import { ARISTOTLE_MODES, type AristotleLearningMode } from '@/lib/ai/aristotle-modes'

export type RetentionPolicy = 'ephemeral_until_approved' | 'session_only' | 'approved_90d'
export type AcademicIntegrityMode = 'strict' | 'standard'

export interface CourseGovernanceOverride {
  enabled?: boolean
  dailyCapMicroUsd?: number
}

export interface TenantAiGovernancePolicy {
  tenantId: string
  aiTutorEnabled: boolean
  emergencyStop: boolean
  allowedModes: AristotleLearningMode[]
  allowedProviders: string[]
  allowedModels: string[]
  allowedSourceTypes: string[]
  academicIntegrityMode: AcademicIntegrityMode
  minorSafeMode: boolean
  retentionPolicy: RetentionPolicy
  perUserMonthlyCapMicroUsd: number
  courseOverrides: Record<string, CourseGovernanceOverride>
}

export const DEFAULT_GOVERNANCE_POLICY: Omit<TenantAiGovernancePolicy, 'tenantId'> = {
  aiTutorEnabled: true,
  emergencyStop: false,
  allowedModes: [...ARISTOTLE_MODES],
  allowedProviders: [],
  allowedModels: [],
  allowedSourceTypes: ['lesson', 'exercise', 'study_guide'],
  academicIntegrityMode: 'strict',
  minorSafeMode: true,
  retentionPolicy: 'ephemeral_until_approved',
  perUserMonthlyCapMicroUsd: 5_000_000,
  courseOverrides: {},
}

export interface PolicyEvaluationResult {
  allowed: boolean
  reason?:
    | 'ai_disabled_for_institution'
    | 'mode_disabled_by_institution'
    | 'ai_disabled_for_course'
    | 'provider_not_allowed'
    | 'model_not_allowed'
  policy: TenantAiGovernancePolicy
}

const SENSITIVE_KEY_PATTERN = /(api_?key|secret|token|password|credential|ciphertext|conversation|prompt)/i

export function redactGovernanceState(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!input || typeof input !== 'object') return {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]'
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactGovernanceState(v as Record<string, unknown>)
    } else {
      out[k] = v
    }
  }
  return out
}

export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`
  }
  return neutralized
}

export async function loadTenantAiGovernancePolicy(
  supabase: SupabaseClient,
  tenantId: string
): Promise<TenantAiGovernancePolicy> {
  const { data } = await supabase
    .from('tenant_ai_governance_policies')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (!data) {
    return { tenantId, ...DEFAULT_GOVERNANCE_POLICY }
  }

  return {
    tenantId,
    aiTutorEnabled: Boolean(data.ai_tutor_enabled),
    emergencyStop: Boolean(data.emergency_stop),
    allowedModes: Array.isArray(data.allowed_modes)
      ? (data.allowed_modes.filter((m: unknown): m is AristotleLearningMode =>
          typeof m === 'string' && (ARISTOTLE_MODES as readonly string[]).includes(m)
        ))
      : [...ARISTOTLE_MODES],
    allowedProviders: Array.isArray(data.allowed_providers) ? data.allowed_providers : [],
    allowedModels: Array.isArray(data.allowed_models) ? data.allowed_models : [],
    allowedSourceTypes: Array.isArray(data.allowed_source_types)
      ? data.allowed_source_types
      : ['lesson', 'exercise', 'study_guide'],
    academicIntegrityMode: data.academic_integrity_mode === 'standard' ? 'standard' : 'strict',
    minorSafeMode: Boolean(data.minor_safe_mode ?? true),
    retentionPolicy:
      data.retention_policy === 'session_only' || data.retention_policy === 'approved_90d'
        ? data.retention_policy
        : 'ephemeral_until_approved',
    perUserMonthlyCapMicroUsd: Number(data.per_user_monthly_cap_micro_usd ?? 5_000_000),
    courseOverrides:
      data.course_overrides && typeof data.course_overrides === 'object'
        ? (data.course_overrides as Record<string, CourseGovernanceOverride>)
        : {},
  }
}

/**
 * Evaluates M6.5 policy hierarchy:
 * Platform -> Institution (emergency_stop / ai_tutor_enabled / allowed_modes / allowlists)
 * -> Course overrides (can restrict, never elevate above institution bans).
 */
export async function evaluateAiGovernancePolicy(params: {
  supabase: SupabaseClient
  tenantId: string
  courseId: number
  mode: AristotleLearningMode
  providerId?: string | null
  modelId?: string | null
}): Promise<PolicyEvaluationResult> {
  const policy = await loadTenantAiGovernancePolicy(params.supabase, params.tenantId)

  if (policy.emergencyStop || !policy.aiTutorEnabled) {
    return { allowed: false, reason: 'ai_disabled_for_institution', policy }
  }

  if (!policy.allowedModes.includes(params.mode)) {
    return { allowed: false, reason: 'mode_disabled_by_institution', policy }
  }

  const courseRule = policy.courseOverrides[String(params.courseId)]
  if (courseRule && courseRule.enabled === false) {
    return { allowed: false, reason: 'ai_disabled_for_course', policy }
  }

  if (
    params.providerId &&
    params.providerId !== 'test-fixture' &&
    policy.allowedProviders.length > 0 &&
    !policy.allowedProviders.includes(params.providerId)
  ) {
    return { allowed: false, reason: 'provider_not_allowed', policy }
  }

  if (
    params.modelId &&
    policy.allowedModels.length > 0 &&
    !policy.allowedModels.includes(params.modelId)
  ) {
    return { allowed: false, reason: 'model_not_allowed', policy }
  }

  return { allowed: true, policy }
}

export async function recordGovernanceAuditEvent(
  supabase: SupabaseClient,
  params: {
    tenantId: string
    actorId: string | null
    actorRole: string
    action: string
    targetResource: string
    beforeState?: Record<string, unknown>
    afterState?: Record<string, unknown>
    correlationId?: string
    outcome: 'allowed' | 'denied' | 'error'
  }
): Promise<void> {
  try {
    await supabase.rpc('log_ai_governance_event', {
      _tenant_id: params.tenantId,
      _actor_id: params.actorId,
      _actor_role: params.actorRole,
      _action: params.action,
      _target_resource: params.targetResource,
      _before_state: redactGovernanceState(params.beforeState),
      _after_state: redactGovernanceState(params.afterState),
      _correlation_id: params.correlationId ?? `gov-${Date.now()}`,
      _outcome: params.outcome,
    })
  } catch {
    // Non-fatal fallback; never expose raw error
  }
}

export interface GovernanceAnalyticsSummary {
  days: number
  totalSessions: number
  activeLearners: number
  realReservedMicroUsd: number
  realSettledMicroUsd: number
  simulatedEstimatedMicroUsd: number
  simulatedTurnCount: number
  realTurnCount: number
  deniedCount: number
  modeBreakdown: Array<{ mode: string; count: number; microUsd: number }>
  providerBreakdown: Array<{ providerId: string; modelId: string; count: number; microUsd: number; isSimulated: boolean }>
}

export async function getTenantAiGovernanceAnalytics(
  supabase: SupabaseClient,
  tenantId: string,
  days = 30
): Promise<GovernanceAnalyticsSummary> {
  const since = new Date(Date.now() - Math.max(1, days) * 86_400_000).toISOString()

  const [{ data: reservations }, { data: sessions }, { count: deniedCount }] = await Promise.all([
    supabase
      .from('ai_budget_reservations')
      .select('user_id, provider_id, model_id, status, reserved_micro_usd, actual_micro_usd, estimated_micro_usd, is_simulated, mode')
      .eq('tenant_id', tenantId)
      .gte('created_at', since)
      .limit(5000),
    supabase
      .from('aristotle_sessions')
      .select('session_id, user_id')
      .eq('tenant_id', tenantId)
      .gte('started_at', since)
      .limit(5000),
    supabase
      .from('ai_governance_audit_events')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('outcome', 'denied')
      .gte('created_at', since),
  ])

  const learners = new Set<string>()
  for (const s of sessions ?? []) {
    if (s.user_id) learners.add(s.user_id)
  }

  let realReservedMicroUsd = 0
  let realSettledMicroUsd = 0
  let simulatedEstimatedMicroUsd = 0
  let simulatedTurnCount = 0
  let realTurnCount = 0

  const modeMap = new Map<string, { count: number; microUsd: number }>()
  const provMap = new Map<string, { providerId: string; modelId: string; count: number; microUsd: number; isSimulated: boolean }>()

  for (const r of reservations ?? []) {
    if (r.user_id) learners.add(r.user_id)
    const isSim = Boolean(r.is_simulated) || r.provider_id === 'test-fixture'
    const settled = r.status === 'settled' ? Number(r.actual_micro_usd ?? 0) : 0
    const reserved = r.status === 'reserved' ? Number(r.reserved_micro_usd ?? 0) : 0
    const cost = settled || reserved || Number(r.estimated_micro_usd ?? 0)

    if (isSim) {
      simulatedTurnCount += 1
      simulatedEstimatedMicroUsd += cost
    } else {
      realTurnCount += 1
      realReservedMicroUsd += reserved
      realSettledMicroUsd += settled
    }

    const modeKey = r.mode || 'tutor_assistance'
    const mEntry = modeMap.get(modeKey) ?? { count: 0, microUsd: 0 }
    mEntry.count += 1
    mEntry.microUsd += cost
    modeMap.set(modeKey, mEntry)

    const pKey = `${r.provider_id}:${r.model_id}:${isSim ? 'sim' : 'real'}`
    const pEntry = provMap.get(pKey) ?? {
      providerId: r.provider_id,
      modelId: r.model_id,
      count: 0,
      microUsd: 0,
      isSimulated: isSim,
    }
    pEntry.count += 1
    pEntry.microUsd += cost
    provMap.set(pKey, pEntry)
  }

  return {
    days,
    totalSessions: (sessions ?? []).length,
    activeLearners: learners.size,
    realReservedMicroUsd,
    realSettledMicroUsd,
    simulatedEstimatedMicroUsd,
    simulatedTurnCount,
    realTurnCount,
    deniedCount: deniedCount ?? 0,
    modeBreakdown: Array.from(modeMap.entries()).map(([mode, v]) => ({ mode, ...v })),
    providerBreakdown: Array.from(provMap.values()),
  }
}
