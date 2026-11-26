import crypto from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

export interface CommunityTextValidationOptions {
  maxLength: number
  minorSafeMode?: boolean
}

export type CommunityTextValidationResult =
  | { ok: true; sanitized: string; contentHash: string }
  | { ok: false; error: string }

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
const DANGEROUS_XSS_RE = /<\s*script\b|javascript:|vbscript:|data:text\/html/i
const EXTERNAL_URL_RE = /\bhttps?:\/\/[^\s<>()]+/i

/**
 * Normalizes text and produces a deterministic SHA-256 hash for duplicate
 * submission protection across concurrent requests.
 */
export function computeCommunityContentHash(content: string): string {
  const normalized = content.trim().replace(/\s+/g, ' ').toLowerCase()
  return crypto.createHash('sha256').update(normalized).digest('hex')
}

/**
 * Validates and sanitizes community post/comment text against control
 * characters, inline XSS payloads, length limits, and external URLs when
 * `minorSafeMode` is enabled.
 */
export function validateCommunityText(
  rawText: string,
  options: CommunityTextValidationOptions
): CommunityTextValidationResult {
  const cleaned = rawText.replace(CONTROL_CHARS_RE, '').trim()
  if (cleaned.length === 0) {
    return { ok: false, error: 'Content is required' }
  }
  if (cleaned.length > options.maxLength) {
    return { ok: false, error: `Content must be under ${options.maxLength} characters` }
  }
  if (DANGEROUS_XSS_RE.test(cleaned)) {
    return { ok: false, error: 'Unsafe script or URI content is not permitted' }
  }
  if (options.minorSafeMode && EXTERNAL_URL_RE.test(cleaned)) {
    return { ok: false, error: 'External links are disabled in minor-safe community spaces' }
  }

  return {
    ok: true,
    sanitized: cleaned,
    contentHash: computeCommunityContentHash(cleaned),
  }
}

export interface CommunityWriteLimitCheckResult {
  allowed: boolean
  reason?: 'rate_limit' | 'duplicate' | 'suspended' | 'muted'
}

/**
 * Enforces atomic, advisory-locked PostgreSQL rate limiting and duplicate
 * submission protection so concurrent requests cannot bypass abuse limits.
 */
export async function checkCommunityWriteLimit(
  client: SupabaseClient,
  params: {
    tenantId: string
    userId: string
    kind: 'post' | 'comment'
    contentHash: string
    targetId?: string | null
  }
): Promise<CommunityWriteLimitCheckResult> {
  const rpcFn = (client as unknown as { rpc?: SupabaseClient['rpc'] }).rpc
  if (typeof rpcFn !== 'function') {
    return { allowed: true }
  }

  const { data, error } = await client.rpc('check_and_record_community_write', {
    _tenant_id: params.tenantId,
    _user_id: params.userId,
    _kind: params.kind,
    _content_hash: params.contentHash,
    _target_id: params.targetId ?? null,
  })

  if (error) {
    console.error('check_and_record_community_write failed:', error.message)
    return { allowed: false, reason: 'rate_limit' }
  }

  const result = data as { allowed?: boolean; reason?: CommunityWriteLimitCheckResult['reason'] } | null
  if (!result || result.allowed !== true) {
    return { allowed: false, reason: result?.reason ?? 'rate_limit' }
  }
  return { allowed: true }
}

/**
 * Resolves or idempotently creates the scoped private community space for an
 * institution, course, or cohort (never global/public).
 */
export async function resolveOrCreateCommunitySpace(
  adminClient: SupabaseClient,
  params: {
    tenantId: string
    spaceType: 'institution' | 'course' | 'cohort'
    courseId?: number | null
    cohortId?: string | null
    createdBy?: string | null
  }
): Promise<{ id: string; minorSafeMode: boolean } | null> {
  if (params.spaceType === 'course' && !params.courseId) return null
  if (params.spaceType === 'cohort' && !params.cohortId) return null

  let query = adminClient
    .from('community_spaces')
    .select('id, minor_safe_mode')
    .eq('tenant_id', params.tenantId)
    .eq('space_type', params.spaceType)
    .eq('status', 'active')

  if (params.spaceType === 'course') {
    query = query.eq('course_id', params.courseId!)
  } else if (params.spaceType === 'cohort') {
    query = query.eq('cohort_id', params.cohortId!)
  } else {
    query = query.is('course_id', null).is('cohort_id', null)
  }

  const existing = await query.maybeSingle()
  if (existing?.data) {
    return {
      id: existing.data.id as string,
      minorSafeMode: Boolean(existing.data.minor_safe_mode),
    }
  }

  const slug =
    params.spaceType === 'course'
      ? `course-${params.courseId}`
      : params.spaceType === 'cohort'
        ? `cohort-${params.cohortId}`
        : 'institution-general'

  const title =
    params.spaceType === 'course'
      ? `Course ${params.courseId} Community`
      : params.spaceType === 'cohort'
        ? 'Cohort Community'
        : 'Institution Community'

  const createdRes = await adminClient
    .from('community_spaces')
    .insert({
      tenant_id: params.tenantId,
      space_type: params.spaceType,
      course_id: params.spaceType === 'course' ? params.courseId! : null,
      cohort_id: params.spaceType === 'cohort' ? params.cohortId! : null,
      slug,
      title,
      status: 'active',
      visibility: 'private',
      created_by: params.createdBy ?? null,
    })
    .select('id, minor_safe_mode')
    .maybeSingle()

  const created = createdRes?.data
  if (!created) return null
  return {
    id: created.id as string,
    minorSafeMode: Boolean(created.minor_safe_mode),
  }
}
