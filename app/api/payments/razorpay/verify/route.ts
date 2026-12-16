import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { verifyRazorpayPaymentSignature } from '@/lib/payments/m9/razorpay-adapter'
import { paymentAuthLimiter } from '@/lib/rate-limit'

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser()

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    try {
      await paymentAuthLimiter.check(20, user.id)
    } catch {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    }

    const body = (await req.json().catch(() => null)) as {
      razorpay_order_id?: string
      razorpay_payment_id?: string
      razorpay_signature?: string
    } | null

    const orderId = body?.razorpay_order_id?.trim() ?? ''
    const paymentId = body?.razorpay_payment_id?.trim() ?? ''
    const signature = body?.razorpay_signature?.trim() ?? ''

    if (!orderId || !paymentId || !signature) {
      return NextResponse.json({ error: 'Missing Razorpay payment fields' }, { status: 400 })
    }

    const valid = verifyRazorpayPaymentSignature({ orderId, paymentId, signature })
    if (!valid) {
      return NextResponse.json({ error: 'Invalid Razorpay signature' }, { status: 400 })
    }

    const tenantId = await getCurrentTenantId()
    const admin = createAdminClient()

    const { data: order } = await admin
      .from('payment_orchestration_orders')
      .select('id, status')
      .eq('tenant_id', tenantId)
      .eq('buyer_id', user.id)
      .eq('provider_id', 'razorpay')
      .eq('provider_order_id', orderId)
      .maybeSingle()

    if (!order) {
      return NextResponse.json({ error: 'Order not found for this user and tenant' }, { status: 404 })
    }

    if (order.status === 'PENDING_PROVIDER') {
      await admin
        .from('payment_orchestration_orders')
        .update({
          provider_payment_id: paymentId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', order.id)
        .eq('tenant_id', tenantId)

      await admin.rpc('m9_transition_payment_order', {
        _tenant_id: tenantId,
        _order_id: order.id,
        _next_status: 'AUTHORIZED',
        _source_event_id: `verify:${paymentId}`,
        _refund_delta_minor_units: 0,
      })
    }

    return NextResponse.json({
      verified: true,
      orderId,
      orchestrationOrderId: order.id,
      paymentId,
      status: order.status === 'PENDING_PROVIDER' ? 'AUTHORIZED' : order.status,
    })
  } catch (err) {
    console.error('[razorpay/verify] error:', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Verification failed' },
      { status: 500 },
    )
  }
}
