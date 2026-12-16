import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { verifyRazorpayPaymentSignature, verifyRazorpayWebhookSignature } from '@/lib/payments/m9/razorpay-adapter'
import { fulfillRazorpayOrchestrationOrder } from '@/lib/payments/m9/razorpay-fulfillment'

export async function POST(req: Request) {
  const secrets = [
    process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
    process.env.RAZORPAY_WEBHOOK_SECRET_SECONDARY ?? '',
  ].filter(Boolean)

  if (secrets.length === 0) {
    return NextResponse.json(
      { error: 'Razorpay webhook secret is not configured' },
      { status: 503 }
    )
  }

  const rawBody = await req.text()
  const sig = req.headers.get('x-razorpay-signature')
  const valid = verifyRazorpayWebhookSignature(rawBody, sig, secrets)

  if (!valid) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 })
  }

  let event: {
    event?: string
    payload?: {
      payment?: {
        entity?: {
          id?: string
          order_id?: string
          amount?: number
          currency?: string
          notes?: { tenant_id?: string; orchestration_order_id?: string }
        }
      }
      refund?: {
        entity?: {
          id?: string
          payment_id?: string
          amount?: number
          notes?: { tenant_id?: string; orchestration_order_id?: string }
        }
      }
    }
  }

  try {
    event = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  const eventId = req.headers.get('x-razorpay-event-id') || crypto.createHash('sha256').update(rawBody).digest('hex')
  const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex')
  const correlationId = `rzp-${Date.now()}`

  const admin = createAdminClient()
  const { error: inboxErr } = await admin.from('payment_webhook_inbox').insert({
    provider_id: 'razorpay',
    provider_event_id: eventId,
    payload_sha256: payloadHash,
    signature_valid: true,
    processing_status: 'received',
    correlation_id: correlationId,
  })

  if (inboxErr) {
    // Unique constraint on (provider_id, provider_event_id) -> safe idempotent duplicate ack
    return NextResponse.json({ received: true, duplicate: true }, { status: 200 })
  }

  const entity = event.payload?.payment?.entity
  const tenantId = entity?.notes?.tenant_id
  const orderId = entity?.notes?.orchestration_order_id

  if (event.event === 'payment.captured' && tenantId && orderId) {
    const { data: order } = await admin
      .from('payment_orchestration_orders')
      .select('id, tenant_id, amount_minor_units, currency')
      .eq('id', orderId)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (!order || order.amount_minor_units !== entity?.amount || order.currency !== entity?.currency) {
      await admin
        .from('payment_webhook_inbox')
        .update({ processing_status: 'rejected' })
        .eq('provider_id', 'razorpay')
        .eq('provider_event_id', eventId)
      return NextResponse.json({ error: 'Order mismatch' }, { status: 400 })
    }

    const { error: rpcErr } = await admin.rpc('m9_transition_payment_order', {
      _tenant_id: tenantId,
      _order_id: orderId,
      _next_status: 'CAPTURED',
      _source_event_id: eventId,
      _refund_delta_minor_units: 0,
    })

    if (rpcErr) {
      await admin
        .from('payment_webhook_inbox')
        .update({ processing_status: 'failed' })
        .eq('provider_id', 'razorpay')
        .eq('provider_event_id', eventId)
      return NextResponse.json({ error: 'Failed to capture order' }, { status: 500 })
    }

    const fulfillment = await fulfillRazorpayOrchestrationOrder({
      admin,
      tenantId,
      orderId,
      providerPaymentId: entity?.id ?? null,
    })
    if (!fulfillment.fulfilled && !fulfillment.sandboxGuarded) {
      await admin
        .from('payment_webhook_inbox')
        .update({ processing_status: 'failed' })
        .eq('provider_id', 'razorpay')
        .eq('provider_event_id', eventId)
      return NextResponse.json({ error: fulfillment.reason ?? 'Fulfillment failed' }, { status: 500 })
    }
  } else if (event.event === 'payment.failed' && tenantId && orderId) {
    await admin.rpc('m9_transition_payment_order', {
      _tenant_id: tenantId,
      _order_id: orderId,
      _next_status: 'FAILED',
      _source_event_id: eventId,
      _refund_delta_minor_units: 0,
    })
  } else if (event.event === 'refund.processed') {
    const refundEntity = event.payload?.refund?.entity
    const refundTenant = refundEntity?.notes?.tenant_id ?? tenantId
    const refundOrder = refundEntity?.notes?.orchestration_order_id ?? orderId
    const refundAmount = Number(refundEntity?.amount ?? 0)
    if (refundTenant && refundOrder && refundAmount > 0) {
      const { data: ord } = await admin
        .from('payment_orchestration_orders')
        .select('amount_minor_units, refunded_minor_units')
        .eq('id', refundOrder)
        .eq('tenant_id', refundTenant)
        .maybeSingle()

      if (ord) {
        const nextRefunded = Number(ord.refunded_minor_units ?? 0) + refundAmount
        const nextStatus =
          nextRefunded >= Number(ord.amount_minor_units ?? 0) ? 'REFUNDED' : 'PARTIALLY_REFUNDED'
        await admin.rpc('m9_transition_payment_order', {
          _tenant_id: refundTenant,
          _order_id: refundOrder,
          _next_status: nextStatus,
          _source_event_id: eventId,
          _refund_delta_minor_units: refundAmount,
        })
      }
    }
  }

  await admin
    .from('payment_webhook_inbox')
    .update({ processing_status: 'processed' })
    .eq('provider_id', 'razorpay')
    .eq('provider_event_id', eventId)

  return NextResponse.json({ received: true, duplicate: false }, { status: 200 })
}
