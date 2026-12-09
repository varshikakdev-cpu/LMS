import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'

const convertSchema = z.object({
  tenantSlug: z.string().trim().toLowerCase().min(2).max(60).optional(),
  productSlug: z.string().trim().toLowerCase().min(2).max(40),
  referralCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{4,24}$/),
  referredEmail: z.string().trim().email(),
  externalOrderId: z.string().trim().min(2).max(120),
  amountCents: z.number().int().min(100),
})

function verifyApiKey(provided: string | null): boolean {
  const expected = process.env.AFFILIATE_CONVERSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!provided || !expected) return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/**
 * Cross-App SaaS Affiliate Conversion Endpoint
 * Supports both Platform-owned SaaS products (`tenantSlug` omitted) and
 * Organization-owned SaaS products (`tenantSlug` provided).
 */
export async function POST(request: NextRequest) {
  if (!verifyApiKey(request.headers.get('x-api-key'))) {
    return NextResponse.json({ error: 'Unauthorized API key' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = convertSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid conversion payload' },
      { status: 400 }
    )
  }

  const { tenantSlug, productSlug, referralCode, referredEmail, externalOrderId, amountCents } =
    parsed.data
  const admin = createAdminClient()

  let tenantId: string | null = null
  const scope: 'platform' | 'school' = tenantSlug ? 'school' : 'platform'

  if (tenantSlug) {
    const { data: tenant } = await admin
      .from('tenants')
      .select('id, status')
      .eq('slug', tenantSlug)
      .maybeSingle()
    if (!tenant || tenant.status !== 'active') {
      return NextResponse.json({ error: 'Organization not found or inactive' }, { status: 404 })
    }
    tenantId = tenant.id
  }

  // 1. Validate active SaaS product within matching scope
  const productQuery = admin
    .from('platform_saas_products')
    .select('*')
    .eq('slug', productSlug)

  const { data: product } = tenantId
    ? await productQuery.eq('tenant_id', tenantId).maybeSingle()
    : await productQuery.is('tenant_id', null).maybeSingle()

  if (!product || product.status !== 'active') {
    return NextResponse.json({ error: 'SaaS product not found or paused' }, { status: 404 })
  }

  // 2. Validate active referral code within matching scope
  const codeQuery = admin
    .from('referral_codes')
    .select('*')
    .eq('code', referralCode)
    .eq('scope', scope)

  const { data: codeRow } = tenantId
    ? await codeQuery.eq('tenant_id', tenantId).maybeSingle()
    : await codeQuery.is('tenant_id', null).maybeSingle()

  if (!codeRow || codeRow.status !== 'active') {
    return NextResponse.json({ error: 'Referral code not found or inactive' }, { status: 404 })
  }
  if (codeRow.expires_at && new Date(codeRow.expires_at) <= new Date()) {
    return NextResponse.json({ error: 'Referral code expired' }, { status: 400 })
  }
  if (codeRow.max_uses !== null && codeRow.uses_count >= codeRow.max_uses) {
    return NextResponse.json({ error: 'Referral code max uses reached' }, { status: 400 })
  }

  // 3. Anti-self-referral check against referrer's auth email
  const { data: referrerUser } = await admin.auth.admin.getUserById(codeRow.referrer_user_id)
  if (referrerUser?.user?.email?.toLowerCase() === referredEmail.toLowerCase()) {
    return NextResponse.json({ error: 'Self-referral is not allowed' }, { status: 400 })
  }

  const { data: userPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  const matchedBuyer = userPage?.users.find(
    (u) => u.email?.toLowerCase() === referredEmail.toLowerCase()
  )

  const commissionPercent = Number(codeRow.commission_percent ?? product.default_commission_percent)
  const commissionCents = Math.round((amountCents * commissionPercent) / 100)
  const availableAt = new Date(
    Date.now() + (product.hold_days ?? 14) * 24 * 60 * 60 * 1000
  ).toISOString()

  const { data: redemption, error } = await admin
    .from('referral_redemptions')
    .insert({
      referral_code_id: codeRow.id,
      scope,
      tenant_id: tenantId,
      referrer_user_id: codeRow.referrer_user_id,
      referred_user_id: matchedBuyer?.id ?? null,
      referred_email: referredEmail.toLowerCase(),
      saas_product_id: product.id,
      external_order_id: externalOrderId,
      order_amount_cents: amountCents,
      commission_cents: commissionCents,
      status: 'pending',
      available_at: availableAt,
      note: `${product.name} (${product.commission_type}) · Order ${externalOrderId}`,
    })
    .select('id, status, commission_cents, available_at')
    .single()

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'Duplicate conversion: order already recorded' }, { status: 409 })
    }
    return NextResponse.json({ error: error.message }, { status: 400 })
  }

  await admin
    .from('referral_codes')
    .update({ uses_count: codeRow.uses_count + 1, updated_at: new Date().toISOString() })
    .eq('id', codeRow.id)

  return NextResponse.json({
    ok: true,
    scope,
    redemptionId: redemption.id,
    product: product.name,
    commissionCents: redemption.commission_cents,
    status: redemption.status,
    availableAt: redemption.available_at,
  })
}
