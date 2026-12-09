import { createAdminClient } from '@/lib/supabase/admin'
import type { ReferralCodeRecord, ReferralRedemptionRecord } from '@/app/actions/referrals'

export async function loadScopedReferrals(options: {
  scope: 'platform' | 'school'
  tenantId?: string | null
  referrerUserId?: string
}): Promise<{ codes: ReferralCodeRecord[]; redemptions: ReferralRedemptionRecord[] }> {
  const admin = createAdminClient()

  let codeQ = admin
    .from('referral_codes')
    .select('*')
    .eq('scope', options.scope)
    .order('created_at', { ascending: false })

  let redQ = admin
    .from('referral_redemptions')
    .select('*')
    .eq('scope', options.scope)
    .order('created_at', { ascending: false })
    .limit(100)

  if (options.scope === 'school' && options.tenantId) {
    codeQ = codeQ.eq('tenant_id', options.tenantId)
    redQ = redQ.eq('tenant_id', options.tenantId)
  } else if (options.scope === 'platform') {
    codeQ = codeQ.is('tenant_id', null)
    redQ = redQ.is('tenant_id', null)
  }

  if (options.referrerUserId) {
    codeQ = codeQ.eq('referrer_user_id', options.referrerUserId)
    redQ = redQ.eq('referrer_user_id', options.referrerUserId)
  }

  const [{ data: codesRaw }, { data: redRaw }] = await Promise.all([codeQ, redQ])

  const userIds = new Set<string>()
  for (const c of codesRaw ?? []) userIds.add(c.referrer_user_id)
  for (const r of redRaw ?? []) {
    userIds.add(r.referrer_user_id)
    if (r.referred_user_id) userIds.add(r.referred_user_id)
  }

  const profileMap = new Map<string, string | null>()
  if (userIds.size > 0) {
    const { data: profiles } = await admin
      .from('profiles')
      .select('id, full_name')
      .in('id', Array.from(userIds))
    for (const p of profiles ?? []) {
      profileMap.set(p.id, p.full_name)
    }
  }

  const codeById = new Map((codesRaw ?? []).map((c) => [c.id, c.code]))

  return {
    codes: (codesRaw ?? []).map((c) => ({
      ...c,
      commission_percent: Number(c.commission_percent),
      discount_percent: Number(c.discount_percent),
      scope: c.scope as 'platform' | 'school',
      status: c.status as 'active' | 'paused' | 'expired',
      referrer_name: profileMap.get(c.referrer_user_id) ?? null,
    })),
    redemptions: (redRaw ?? []).map((r) => ({
      ...r,
      scope: r.scope as 'platform' | 'school',
      status: r.status as 'pending' | 'approved' | 'paid' | 'rejected',
      code: codeById.get(r.referral_code_id) ?? undefined,
      referrer_name: profileMap.get(r.referrer_user_id) ?? null,
      referred_name:
        (r.referred_user_id ? profileMap.get(r.referred_user_id) : null) ??
        (r as { referred_email?: string | null }).referred_email ??
        null,
    })),
  }
}
