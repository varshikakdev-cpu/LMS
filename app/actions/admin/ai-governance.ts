'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { ARISTOTLE_MODES } from '@/lib/ai/aristotle-modes'
import {
  getTenantAiGovernanceAnalytics,
  loadTenantAiGovernancePolicy,
  recordGovernanceAuditEvent,
  type GovernanceAnalyticsSummary,
  type TenantAiGovernancePolicy,
} from '@/lib/ai/governance/policy-engine'

const updateGovernanceSchema = z.object({
  aiTutorEnabled: z.boolean(),
  emergencyStop: z.boolean(),
  allowedModes: z.array(z.enum(ARISTOTLE_MODES)),
  allowedProviders: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  allowedModels: z.array(z.string().trim().min(1).max(128)).max(50).optional(),
  allowedSourceTypes: z.array(z.enum(['lesson', 'exercise', 'study_guide'])).min(1),
  academicIntegrityMode: z.enum(['strict', 'standard']),
  minorSafeMode: z.boolean(),
  retentionPolicy: z.enum(['ephemeral_until_approved', 'session_only']),
  perUserDailyCapMicroUsd: z.number().int().min(0).max(1_000_000_000),
  perUserMonthlyCapMicroUsd: z.number().int().min(0).max(5_000_000_000),
  tenantDailyCapMicroUsd: z.number().int().min(0).max(50_000_000_000),
  tenantMonthlyCapMicroUsd: z.number().int().min(0).max(500_000_000_000),
  courseOverrideCourseId: z.number().int().positive().optional(),
  courseOverrideEnabled: z.boolean().optional(),
})

export interface GovernanceSnapshot {
  policy: TenantAiGovernancePolicy
  budget: {
    perUserDailyCapMicroUsd: number
    tenantDailyCapMicroUsd: number
    tenantMonthlyCapMicroUsd: number
  }
  analytics: GovernanceAnalyticsSummary
  auditEvents: Array<{
    id: string
    action: string
    targetResource: string
    actorRole: string
    outcome: string
    createdAt: string
  }>
}

async function requireTenantAdmin() {
  const [role, tenantId, userId] = await Promise.all([
    getUserRole(),
    getCurrentTenantId(),
    getCurrentUserId(),
  ])
  if (role !== 'admin' || !userId || !tenantId) {
    return null
  }
  return { tenantId, userId, role }
}

export async function getTenantAiGovernanceSnapshot(days = 30): Promise<
  | { ok: true; data: GovernanceSnapshot }
  | { ok: false; error: 'unauthorized' }
> {
  const ctx = await requireTenantAdmin()
  if (!ctx) return { ok: false, error: 'unauthorized' }

  const admin = createAdminClient()
  const [policy, { data: budgetRow }, analytics, { data: auditRows }] = await Promise.all([
    loadTenantAiGovernancePolicy(admin, ctx.tenantId),
    admin
      .from('ai_budget_policies')
      .select('per_user_daily_cap_micro_usd, tenant_daily_cap_micro_usd, tenant_monthly_cap_micro_usd')
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle(),
    getTenantAiGovernanceAnalytics(admin, ctx.tenantId, days),
    admin
      .from('ai_governance_audit_events')
      .select('id, action, target_resource, actor_role, outcome, created_at')
      .eq('tenant_id', ctx.tenantId)
      .order('created_at', { ascending: false })
      .limit(25),
  ])

  return {
    ok: true,
    data: {
      policy,
      budget: {
        perUserDailyCapMicroUsd: Number(budgetRow?.per_user_daily_cap_micro_usd ?? 500_000),
        tenantDailyCapMicroUsd: Number(budgetRow?.tenant_daily_cap_micro_usd ?? 10_000_000),
        tenantMonthlyCapMicroUsd: Number(budgetRow?.tenant_monthly_cap_micro_usd ?? 100_000_000),
      },
      analytics,
      auditEvents: (auditRows ?? []).map((r) => ({
        id: r.id,
        action: r.action,
        targetResource: r.target_resource,
        actorRole: r.actor_role,
        outcome: r.outcome,
        createdAt: r.created_at,
      })),
    },
  }
}

export async function updateTenantAiGovernancePolicy(
  rawInput: z.infer<typeof updateGovernanceSchema>
): Promise<{ ok: true } | { ok: false; error: 'unauthorized' | 'invalid_input' }> {
  const ctx = await requireTenantAdmin()
  if (!ctx) return { ok: false, error: 'unauthorized' }

  const parsed = updateGovernanceSchema.safeParse(rawInput)
  if (!parsed.success) return { ok: false, error: 'invalid_input' }
  const input = parsed.data

  const admin = createAdminClient()
  const beforePolicy = await loadTenantAiGovernancePolicy(admin, ctx.tenantId)
  const nextOverrides = { ...beforePolicy.courseOverrides }
  if (input.courseOverrideCourseId && typeof input.courseOverrideEnabled === 'boolean') {
    nextOverrides[String(input.courseOverrideCourseId)] = {
      ...nextOverrides[String(input.courseOverrideCourseId)],
      enabled: input.courseOverrideEnabled,
    }
  }

  await Promise.all([
    admin.from('tenant_ai_governance_policies').upsert(
      {
        tenant_id: ctx.tenantId,
        ai_tutor_enabled: input.aiTutorEnabled,
        emergency_stop: input.emergencyStop,
        allowed_modes: input.allowedModes,
        allowed_providers: input.allowedProviders ?? beforePolicy.allowedProviders,
        allowed_models: input.allowedModels ?? beforePolicy.allowedModels,
        allowed_source_types: input.allowedSourceTypes,
        academic_integrity_mode: input.academicIntegrityMode,
        minor_safe_mode: input.minorSafeMode,
        retention_policy: input.retentionPolicy,
        per_user_monthly_cap_micro_usd: input.perUserMonthlyCapMicroUsd,
        course_overrides: nextOverrides,
        updated_by: ctx.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenant_id' }
    ),
    admin.from('ai_budget_policies').upsert(
      {
        tenant_id: ctx.tenantId,
        per_user_daily_cap_micro_usd: input.perUserDailyCapMicroUsd,
        tenant_daily_cap_micro_usd: input.tenantDailyCapMicroUsd,
        tenant_monthly_cap_micro_usd: input.tenantMonthlyCapMicroUsd,
        updated_by: ctx.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenant_id' }
    ),
  ])

  await recordGovernanceAuditEvent(admin, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorRole: ctx.role,
    action: input.emergencyStop !== beforePolicy.emergencyStop ? 'emergency_stop_toggled' : 'policy_updated',
    targetResource: `tenant:${ctx.tenantId}:ai_governance`,
    beforeState: {
      aiTutorEnabled: beforePolicy.aiTutorEnabled,
      emergencyStop: beforePolicy.emergencyStop,
      allowedModes: beforePolicy.allowedModes,
      perUserMonthlyCapMicroUsd: beforePolicy.perUserMonthlyCapMicroUsd,
    },
    afterState: {
      aiTutorEnabled: input.aiTutorEnabled,
      emergencyStop: input.emergencyStop,
      allowedModes: input.allowedModes,
      perUserDailyCapMicroUsd: input.perUserDailyCapMicroUsd,
      perUserMonthlyCapMicroUsd: input.perUserMonthlyCapMicroUsd,
      tenantDailyCapMicroUsd: input.tenantDailyCapMicroUsd,
      tenantMonthlyCapMicroUsd: input.tenantMonthlyCapMicroUsd,
    },
    outcome: 'allowed',
  })

  revalidatePath('/dashboard/admin/settings/ai')
  revalidatePath('/dashboard/admin/ai-usage')
  return { ok: true }
}

export async function toggleEmergencyAiStop(
  enabled: boolean
): Promise<{ ok: true } | { ok: false; error: 'unauthorized' }> {
  const ctx = await requireTenantAdmin()
  if (!ctx) return { ok: false, error: 'unauthorized' }

  const admin = createAdminClient()
  const before = await loadTenantAiGovernancePolicy(admin, ctx.tenantId)
  await admin.from('tenant_ai_governance_policies').upsert(
    {
      tenant_id: ctx.tenantId,
      emergency_stop: enabled,
      updated_by: ctx.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'tenant_id' }
  )

  await recordGovernanceAuditEvent(admin, {
    tenantId: ctx.tenantId,
    actorId: ctx.userId,
    actorRole: ctx.role,
    action: 'emergency_stop_toggled',
    targetResource: `tenant:${ctx.tenantId}:emergency_stop`,
    beforeState: { emergencyStop: before.emergencyStop },
    afterState: { emergencyStop: enabled },
    outcome: 'allowed',
  })

  revalidatePath('/dashboard/admin/settings/ai')
  revalidatePath('/dashboard/admin/ai-usage')
  return { ok: true }
}
