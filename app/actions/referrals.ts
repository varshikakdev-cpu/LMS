'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { getUserRole, isSuperAdmin } from '@/lib/supabase/get-user-role'

const CODE_REGEX = /^[A-Z0-9_-]{4,24}$/

const createCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => CODE_REGEX.test(v), 'Code must be 4–24 uppercase letters, numbers, _ or -'),
  scope: z.enum(['platform', 'school']),
  referrerEmail: z.string().trim().email('Enter a valid referrer email'),
  label: z.string().trim().max(80).optional(),
  courseId: z.number().int().positive().nullable().optional(),
  commissionPercent: z.number().min(0).max(50),
  discountPercent: z.number().min(0).max(50),
  maxUses: z.number().int().min(1).max(100000).nullable().optional(),
  expiresAt: z.string().nullable().optional(),
})

export interface ReferralCodeRecord {
  id: string
  code: string
  scope: 'platform' | 'school'
  tenant_id: string | null
  course_id: number | null
  referrer_user_id: string
  referrer_name?: string | null
  label: string | null
  commission_percent: number
  discount_percent: number
  max_uses: number | null
  uses_count: number
  status: 'active' | 'paused' | 'expired'
  expires_at: string | null
  created_at: string
}

export interface ReferralRedemptionRecord {
  id: string
  referral_code_id: string
  code?: string
  scope: 'platform' | 'school'
  tenant_id: string | null
  referrer_user_id: string
  referred_user_id: string
  referrer_name?: string | null
  referred_name?: string | null
  order_amount_cents: number
  commission_cents: number
  status: 'pending' | 'approved' | 'paid' | 'rejected'
  note: string | null
  created_at: string
  reviewed_at: string | null
  paid_at: string | null
}

async function getAuthenticatedUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user
}

export async function createReferralCode(input: z.infer<typeof createCodeSchema>) {
  const parsed = createCodeSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false as const, error: parsed.error.issues[0]?.message || 'Invalid referral code input' }
  }

  const user = await getAuthenticatedUser()
  if (!user) return { success: false as const, error: 'Unauthorized' }

  const data = parsed.data
  const admin = createAdminClient()

  let tenantId: string | null = null
  if (data.scope === 'platform') {
    if (!(await isSuperAdmin())) {
      return { success: false as const, error: 'Only Super Admins can create platform affiliate codes' }
    }
  } else {
    const role = await getUserRole()
    if (role !== 'admin') {
      return { success: false as const, error: 'Only School Admins can create school affiliate codes' }
    }
    tenantId = await getCurrentTenantId()
  }

  // Resolve referrer by email from profiles / auth users
  const { data: userLookup, error: lookupErr } = await admin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  })
  if (lookupErr) {
    return { success: false as const, error: 'Could not look up referrer user' }
  }
  const targetUser = userLookup.users.find(
    (u) => u.email?.toLowerCase() === data.referrerEmail.toLowerCase()
  )
  if (!targetUser) {
    return { success: false as const, error: `No registered user found for ${data.referrerEmail}` }
  }

  if (data.scope === 'school' && tenantId) {
    const { data: membership } = await admin
      .from('tenant_users')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('user_id', targetUser.id)
      .eq('status', 'active')
      .maybeSingle()
    if (!membership) {
      return { success: false as const, error: 'Referrer must be an active member of this school' }
    }
  }

  const { data: created, error } = await admin
    .from('referral_codes')
    .insert({
      code: data.code,
      scope: data.scope,
      tenant_id: tenantId,
      course_id: data.scope === 'school' ? (data.courseId ?? null) : null,
      referrer_user_id: targetUser.id,
      label: data.label || null,
      commission_percent: data.commissionPercent,
      discount_percent: data.discountPercent,
      max_uses: data.maxUses ?? null,
      expires_at: data.expiresAt || null,
      status: 'active',
    })
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      return { success: false as const, error: `Referral code "${data.code}" already exists` }
    }
    return { success: false as const, error: error.message }
  }

  revalidatePath('/dashboard/admin/referrals')
  revalidatePath('/platform/referrals')
  return { success: true as const, data: created }
}

export async function createMyStudentReferralCode() {
  const user = await getAuthenticatedUser()
  if (!user) return { success: false as const, error: 'Unauthorized' }

  const tenantId = await getCurrentTenantId()
  const admin = createAdminClient()

  // Restrict to one active personal school referral code per student
  const { data: existing } = await admin
    .from('referral_codes')
    .select('*')
    .eq('scope', 'school')
    .eq('tenant_id', tenantId)
    .eq('referrer_user_id', user.id)
    .limit(1)
    .maybeSingle()

  if (existing) {
    return { success: true as const, data: existing }
  }

  const prefix = (user.email?.split('@')[0] || 'AFF')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)
  const suffix = user.id.replace(/-/g, '').slice(0, 4).toUpperCase()
  const generatedCode = `${prefix || 'AFF'}${suffix}`.slice(0, 20)

  const { data: created, error } = await admin
    .from('referral_codes')
    .insert({
      code: generatedCode,
      scope: 'school',
      tenant_id: tenantId,
      referrer_user_id: user.id,
      label: 'Personal Affiliate Link',
      commission_percent: 10,
      discount_percent: 10,
      max_uses: 50,
      status: 'active',
    })
    .select('*')
    .single()

  if (error) return { success: false as const, error: error.message }

  revalidatePath('/dashboard/student/referrals')
  revalidatePath('/dashboard/admin/referrals')
  return { success: true as const, data: created }
}

export async function toggleReferralCodeStatus(codeId: string, nextStatus: 'active' | 'paused') {
  const user = await getAuthenticatedUser()
  if (!user) return { success: false as const, error: 'Unauthorized' }

  const admin = createAdminClient()
  const { data: codeRow } = await admin
    .from('referral_codes')
    .select('id, scope, tenant_id')
    .eq('id', codeId)
    .maybeSingle()

  if (!codeRow) return { success: false as const, error: 'Referral code not found' }

  if (codeRow.scope === 'platform') {
    if (!(await isSuperAdmin())) return { success: false as const, error: 'Forbidden' }
  } else {
    const role = await getUserRole()
    const tenantId = await getCurrentTenantId()
    if (role !== 'admin' || codeRow.tenant_id !== tenantId) {
      return { success: false as const, error: 'Forbidden' }
    }
  }

  const { error } = await admin
    .from('referral_codes')
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq('id', codeId)

  if (error) return { success: false as const, error: error.message }

  revalidatePath('/dashboard/admin/referrals')
  revalidatePath('/platform/referrals')
  return { success: true as const }
}

export async function redeemReferralCode(input: {
  code: string
  scope: 'platform' | 'school'
  orderAmountCents?: number
  note?: string
}) {
  const normalized = input.code.trim().toUpperCase()
  if (!CODE_REGEX.test(normalized)) {
    return { success: false as const, error: 'Invalid referral code format' }
  }

  const user = await getAuthenticatedUser()
  if (!user) return { success: false as const, error: 'Please sign in to apply a referral code' }

  const admin = createAdminClient()
  const tenantId = input.scope === 'school' ? await getCurrentTenantId() : null

  const query = admin.from('referral_codes').select('*').eq('code', normalized).eq('scope', input.scope)
  const { data: codeRow } = tenantId
    ? await query.eq('tenant_id', tenantId).maybeSingle()
    : await query.is('tenant_id', null).maybeSingle()

  if (!codeRow) {
    return { success: false as const, error: 'Referral code not found for this organization' }
  }
  if (codeRow.status !== 'active') {
    return { success: false as const, error: 'This referral code is currently paused or expired' }
  }
  if (codeRow.expires_at && new Date(codeRow.expires_at) <= new Date()) {
    return { success: false as const, error: 'This referral code has expired' }
  }
  if (codeRow.max_uses !== null && codeRow.uses_count >= codeRow.max_uses) {
    return { success: false as const, error: 'This referral code has reached its maximum usage limit' }
  }
  if (codeRow.referrer_user_id === user.id) {
    return { success: false as const, error: 'Self-referral is not allowed: you cannot redeem your own code' }
  }

  const orderCents = Math.max(0, Math.round(input.orderAmountCents ?? 0))
  const commissionCents = Math.round((orderCents * Number(codeRow.commission_percent)) / 100)

  const { data: redemption, error } = await admin
    .from('referral_redemptions')
    .insert({
      referral_code_id: codeRow.id,
      scope: codeRow.scope,
      tenant_id: codeRow.tenant_id,
      course_id: codeRow.course_id,
      referrer_user_id: codeRow.referrer_user_id,
      referred_user_id: user.id,
      order_amount_cents: orderCents,
      commission_cents: commissionCents,
      status: 'pending',
      note: input.note?.trim().slice(0, 200) || null,
    })
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      return { success: false as const, error: 'You have already redeemed this referral code' }
    }
    return { success: false as const, error: error.message }
  }

  await admin
    .from('referral_codes')
    .update({ uses_count: codeRow.uses_count + 1, updated_at: new Date().toISOString() })
    .eq('id', codeRow.id)

  revalidatePath('/dashboard/student/referrals')
  revalidatePath('/dashboard/admin/referrals')
  revalidatePath('/platform/referrals')
  return {
    success: true as const,
    data: redemption,
    discountPercent: Number(codeRow.discount_percent),
  }
}

export async function reviewReferralRedemption(
  redemptionId: string,
  action: 'approve' | 'mark_paid' | 'reject'
) {
  const user = await getAuthenticatedUser()
  if (!user) return { success: false as const, error: 'Unauthorized' }

  const admin = createAdminClient()
  const { data: row } = await admin
    .from('referral_redemptions')
    .select('*')
    .eq('id', redemptionId)
    .maybeSingle()

  if (!row) return { success: false as const, error: 'Referral redemption not found' }

  if (row.scope === 'platform') {
    if (!(await isSuperAdmin())) return { success: false as const, error: 'Forbidden' }
  } else {
    const role = await getUserRole()
    const tenantId = await getCurrentTenantId()
    if (role !== 'admin' || row.tenant_id !== tenantId) {
      return { success: false as const, error: 'Forbidden' }
    }
  }

  // Strict payout state machine
  if (row.status === 'paid' || row.status === 'rejected') {
    return { success: false as const, error: `Cannot change redemption already marked ${row.status}` }
  }
  if (action === 'mark_paid' && row.status !== 'approved') {
    return { success: false as const, error: 'Approve the commission before marking it paid' }
  }
  if (action === 'approve' && row.status !== 'pending') {
    return { success: false as const, error: 'Only pending redemptions can be approved' }
  }

  const now = new Date().toISOString()
  const nextStatus = action === 'approve' ? 'approved' : action === 'mark_paid' ? 'paid' : 'rejected'
  const updatePayload: Record<string, unknown> = { status: nextStatus }
  if (action === 'approve' || action === 'reject') updatePayload.reviewed_at = now
  if (action === 'mark_paid') updatePayload.paid_at = now

  const { error } = await admin
    .from('referral_redemptions')
    .update(updatePayload)
    .eq('id', redemptionId)

  if (error) return { success: false as const, error: error.message }

  revalidatePath('/dashboard/admin/referrals')
  revalidatePath('/platform/referrals')
  revalidatePath('/dashboard/student/referrals')
  return { success: true as const }
}
