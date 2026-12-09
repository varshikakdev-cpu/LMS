import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeBillingMode } from '@/lib/billing/billing-mode'
import { BILLING_MODE_FALLBACK_PLAN_SLUG, type PlanLimits } from '@/lib/billing/plan-limits'

export interface CompedOfferNotice {
  tenantId: string
  tenantName: string
  billingMode: 'comped' | 'internal'
  planSlug: string
  planName: string
  monthlyValueUsd: number | null
  feePercent: number
  reason: string | null
  compedAt: string | null
  compedUntil: string | null
  daysRemaining: number | null
  maxCourses: number | null
  maxStudents: number | null
  unlockedFeatures: string[]
}

const FEATURE_LABELS: Array<{ key: string; label: string }> = [
  { key: 'custom_branding', label: 'Custom Branding' },
  { key: 'custom_domain', label: 'Custom Domain' },
  { key: 'ai_grading', label: 'AI Grading' },
  { key: 'store', label: 'Course Storefront' },
  { key: 'priority_support', label: 'Priority Support' },
  { key: 'white_label', label: 'White Label' },
  { key: 'remove_branding', label: 'Remove Platform Branding' },
  { key: 'voice_exercises', label: 'Voice Exercises' },
  { key: 'community', label: 'Community & Forums' },
  { key: 'landing_pages', label: 'Landing Page Builder' },
]

function extractUnlockedFeatures(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  const map = raw as Record<string, unknown>
  const out: string[] = []

  if (map.analytics === 'advanced') out.push('Advanced Analytics')
  else if (map.analytics === 'basic' || map.analytics === true) out.push('Analytics')

  if (map.certificates === 'custom') out.push('Custom Certificates')
  else if (map.certificates === 'basic' || map.certificates === true) out.push('Certificates')

  for (const item of FEATURE_LABELS) {
    if (map[item.key] === true) {
      out.push(item.label)
    }
  }
  return out.slice(0, 8)
}

/**
 * Fetch active complimentary / internal billing offer details for an organization's
 * admin congratulations popup. Returns null for normal paid schools or when the
 * popup was already acknowledged.
 */
export async function getCompedOfferNotice(tenantId: string): Promise<CompedOfferNotice | null> {
  const admin = createAdminClient()

  const { data: tenant } = await admin
    .from('tenants')
    .select('id, name, plan, billing_mode, comped_until, comped_reason, comped_at, fee_percent_override, comped_notice_sent')
    .eq('id', tenantId)
    .maybeSingle()

  if (!tenant) return null

  const mode = normalizeBillingMode((tenant as { billing_mode?: unknown }).billing_mode)
  if (mode !== 'comped' && mode !== 'internal') return null

  const noticeSent =
    tenant.comped_notice_sent && typeof tenant.comped_notice_sent === 'object' && !Array.isArray(tenant.comped_notice_sent)
      ? (tenant.comped_notice_sent as Record<string, unknown>)
      : {}

  if (noticeSent.offer_popup_dismissed === true) {
    return null
  }

  const planSlug =
    mode === 'internal'
      ? BILLING_MODE_FALLBACK_PLAN_SLUG
      : ((tenant.plan as string | null) || BILLING_MODE_FALLBACK_PLAN_SLUG)

  let { data: planRow } = await admin
    .from('platform_plans')
    .select('name, price_monthly, transaction_fee_percent, limits, features')
    .eq('slug', planSlug)
    .maybeSingle()

  if (!planRow && planSlug !== BILLING_MODE_FALLBACK_PLAN_SLUG) {
    const fallback = await admin
      .from('platform_plans')
      .select('name, price_monthly, transaction_fee_percent, limits, features')
      .eq('slug', BILLING_MODE_FALLBACK_PLAN_SLUG)
      .maybeSingle()
    planRow = fallback.data
  }

  const limits = (planRow?.limits ?? null) as PlanLimits
  const isInternal = mode === 'internal'
  const maxCourses =
    isInternal || !limits || limits.max_courses === undefined || limits.max_courses < 0
      ? null
      : limits.max_courses
  const maxStudents =
    isInternal || !limits || limits.max_students === undefined || limits.max_students < 0
      ? null
      : limits.max_students

  const feePercent = isInternal
    ? 0
    : typeof tenant.fee_percent_override === 'number'
      ? tenant.fee_percent_override
      : typeof planRow?.transaction_fee_percent === 'number'
        ? planRow.transaction_fee_percent
        : 0

  const compedUntil = (tenant.comped_until as string | null) ?? null
  let daysRemaining: number | null = null
  if (compedUntil) {
    const diffMs = new Date(compedUntil).getTime() - Date.now()
    if (Number.isFinite(diffMs)) {
      daysRemaining = Math.max(0, Math.ceil(diffMs / 86_400_000))
    }
  }

  const rawPrice = (planRow as { price_monthly?: number | null } | null)?.price_monthly
  const monthlyValueUsd = typeof rawPrice === 'number' && rawPrice > 0 ? rawPrice : null

  return {
    tenantId: tenant.id,
    tenantName: tenant.name || 'Your Organization',
    billingMode: mode,
    planSlug,
    planName: (planRow?.name as string | null) || planSlug.charAt(0).toUpperCase() + planSlug.slice(1),
    monthlyValueUsd,
    feePercent,
    reason: ((tenant.comped_reason as string | null) ?? '').trim() || null,
    compedAt: (tenant.comped_at as string | null) ?? null,
    compedUntil,
    daysRemaining,
    maxCourses,
    maxStudents,
    unlockedFeatures: extractUnlockedFeatures(planRow?.features),
  }
}
