import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import {
  createRazorpayOrder,
  isRazorpayConfigured,
  isRazorpaySandboxConfigured,
} from '@/lib/payments/m9/razorpay-adapter'
import { paymentAuthLimiter } from '@/lib/rate-limit'
import { assertSalesOpen } from '@/lib/billing/sales-gate'
import { isSalesBlockedError } from '@/lib/billing/sales-block-error'

export async function POST(req: NextRequest) {
  try {
    if (!isRazorpayConfigured()) {
      return NextResponse.json(
        { error: 'Razorpay is not configured on this server (missing RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)' },
        { status: 503 },
      )
    }

    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
      await paymentAuthLimiter.check(10, user.id)
    } catch {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    }

    const body = (await req.json().catch(() => null)) as {
      productId?: number | string
      planId?: number | string
      receipt?: string
    } | null

    const productId = body?.productId != null ? Number(body.productId) : null
    const planId = body?.planId != null ? String(body.planId).trim() : null

    if (!productId && !planId) {
      return NextResponse.json(
        { error: 'productId or planId is required' },
        { status: 400 },
      )
    }

    const tenantId = await getCurrentTenantId()
    const admin = createAdminClient()

    let authoritativePrice = 0
    let currency = 'INR'
    const sellerId: string | null = null
    let courseId: number | null = null
    let lineItems: Array<Record<string, unknown>> = []

    if (productId && Number.isInteger(productId) && productId > 0) {
      const { data: product } = await admin
        .from('products')
        .select('product_id, name, price, currency, status')
        .eq('product_id', productId)
        .eq('tenant_id', tenantId)
        .eq('status', 'active')
        .maybeSingle()

      if (!product) {
        return NextResponse.json({ error: 'Active product not found' }, { status: 404 })
      }
      authoritativePrice = Number(product.price ?? 0)
      currency = String(product.currency || 'INR').toUpperCase()
      lineItems = [{ type: 'product', product_id: product.product_id, name: product.name, price: authoritativePrice }]

      const { data: pc } = await admin
        .from('product_courses')
        .select('course_id')
        .eq('product_id', product.product_id)
        .limit(1)
        .maybeSingle()
      courseId = pc?.course_id ?? null
    } else if (planId) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(planId)
      const { data: plan } = await admin
        .from('platform_plans')
        .select('plan_id, slug, name, price_monthly, is_active')
        .eq(isUuid ? 'plan_id' : 'slug', planId)
        .eq('is_active', true)
        .maybeSingle()

      if (!plan) {
        return NextResponse.json({ error: 'Active plan not found' }, { status: 404 })
      }
      authoritativePrice = Number(plan.price_monthly ?? 0)
      currency = 'INR'
      lineItems = [{ type: 'platform_plan', plan_id: plan.plan_id, slug: plan.slug, name: plan.name, price: authoritativePrice }]
    }

    const amountPaise = Math.round(authoritativePrice * 100)
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      return NextResponse.json({ error: 'Item price must be greater than zero' }, { status: 400 })
    }

    try {
      await assertSalesOpen(
        tenantId,
        {
          kind: 'transaction',
          userId: user.id,
          productId: productId && Number.isInteger(productId) && productId > 0 ? productId : null,
          planId: planId || null,
          paymentProvider: 'razorpay',
        },
        admin,
      )
    } catch (gateErr) {
      if (isSalesBlockedError(gateErr)) {
        return NextResponse.json(
          { error: gateErr instanceof Error ? gateErr.message : 'Sales are temporarily unavailable' },
          { status: 403 },
        )
      }
      throw gateErr
    }

    const receipt = body?.receipt?.trim() || `rcpt_${Date.now()}_${user.id.slice(0, 8)}`
    const environmentMode = isRazorpaySandboxConfigured() ? 'SANDBOX' : 'LIVE'

    const { data: orchOrder, error: orchErr } = await admin
      .from('payment_orchestration_orders')
      .insert({
        tenant_id: tenantId,
        buyer_id: user.id,
        seller_id: sellerId,
        course_id: courseId,
        provider_id: 'razorpay',
        environment_mode: environmentMode,
        status: 'CREATED',
        currency,
        amount_minor_units: amountPaise,
        idempotency_key: receipt,
        line_items: lineItems,
      })
      .select('id')
      .single()

    if (orchErr || !orchOrder) {
      return NextResponse.json(
        { error: 'Failed to initialize payment order' },
        { status: 500 },
      )
    }

    const order = await createRazorpayOrder({
      amountPaise,
      currency,
      receipt,
      notes: {
        tenant_id: tenantId,
        user_id: user.id,
        orchestration_order_id: orchOrder.id,
        ...(productId ? { product_id: String(productId) } : {}),
        ...(planId ? { plan_id: planId } : {}),
      },
    })

    await admin
      .from('payment_orchestration_orders')
      .update({
        status: 'PENDING_PROVIDER',
        provider_order_id: order.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orchOrder.id)

    return NextResponse.json({
      orderId: order.id,
      orchestrationOrderId: orchOrder.id,
      amount: order.amount,
      currency: order.currency,
      keyId: process.env.RAZORPAY_KEY_ID,
    })
  } catch (err) {
    console.error('[razorpay/create-order] error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create Razorpay order' },
      { status: 500 },
    )
  }
}
