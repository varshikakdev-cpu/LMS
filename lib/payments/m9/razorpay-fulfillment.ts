import type { SupabaseClient } from '@supabase/supabase-js'

export interface RazorpayFulfillmentResult {
  fulfilled: boolean
  duplicate?: boolean
  sandboxGuarded?: boolean
  transactionId?: number
  reason?: string
}

/**
 * Idempotently records a `successful` transaction in `public.transactions`
 * for a captured Razorpay orchestration order so `after_transaction_insert`
 * creates the corresponding enrollment / entitlement / subscription.
 *
 * Test-mode (`SANDBOX`) orders never grant production entitlements unless
 * `RAZORPAY_SANDBOX_FULFILLMENT=true` or `NODE_ENV !== 'production'`.
 */
export async function fulfillRazorpayOrchestrationOrder(params: {
  admin: SupabaseClient
  tenantId: string
  orderId: string
  providerPaymentId?: string | null
}): Promise<RazorpayFulfillmentResult> {
  const { admin, tenantId, orderId, providerPaymentId } = params

  const { data: order, error: orderErr } = await admin
    .from('payment_orchestration_orders')
    .select(
      'id, tenant_id, buyer_id, course_id, provider_id, environment_mode, status, currency, amount_minor_units, line_items',
    )
    .eq('id', orderId)
    .eq('tenant_id', tenantId)
    .eq('provider_id', 'razorpay')
    .maybeSingle()

  if (orderErr || !order) {
    return { fulfilled: false, reason: 'Orchestration order not found' }
  }

  if (
    order.environment_mode === 'SANDBOX' &&
    process.env.NODE_ENV === 'production' &&
    process.env.RAZORPAY_SANDBOX_FULFILLMENT !== 'true'
  ) {
    return {
      fulfilled: false,
      sandboxGuarded: true,
      reason: 'Sandbox order blocked from granting production entitlements',
    }
  }

  const paymentMethodKey = `razorpay:${order.id}`
  const { data: existingTx } = await admin
    .from('transactions')
    .select('transaction_id')
    .eq('tenant_id', tenantId)
    .eq('payment_provider', 'razorpay')
    .eq('payment_method', paymentMethodKey)
    .limit(1)
    .maybeSingle()

  if (existingTx) {
    return {
      fulfilled: true,
      duplicate: true,
      transactionId: existingTx.transaction_id,
    }
  }

  const items = Array.isArray(order.line_items)
    ? (order.line_items as Array<{ type?: string; product_id?: number; plan_id?: string | number }>)
    : []
  const first = items[0] ?? {}
  const productId = first.type === 'product' && first.product_id ? Number(first.product_id) : null
  const planId = first.type === 'platform_plan' && first.plan_id ? String(first.plan_id) : null

  if (!productId && !planId) {
    return { fulfilled: false, reason: 'Order missing product_id or plan_id' }
  }

  // Captured-order fulfillment must not re-run assertSalesOpen(): new orders
  // are already gated in /api/payments/razorpay/create-order, and previously
  // captured payments must remain reconcilable even if sales close mid-flight.
  const majorAmount = Math.round(Number(order.amount_minor_units ?? 0)) / 100
  const { data: insertedTx, error: txErr } = await admin
    .from('transactions')
    .insert({
      user_id: order.buyer_id,
      product_id: productId,
      plan_id: planId,
      amount: majorAmount,
      currency: String(order.currency || 'inr').toLowerCase(),
      payment_method: paymentMethodKey,
      status: 'successful',
      tenant_id: tenantId,
      payment_provider: 'razorpay',
    })
    .select('transaction_id')
    .single()

  if (txErr || !insertedTx) {
    // Concurrent verify + webhook race: unique constraint 23505 means the sibling
    // request already committed this transaction; treat it as idempotent duplicate.
    if (txErr?.code === '23505') {
      const { data: racedTx } = await admin
        .from('transactions')
        .select('transaction_id')
        .eq('tenant_id', tenantId)
        .eq('payment_method', paymentMethodKey)
        .eq('status', 'successful')
        .limit(1)
        .maybeSingle()

      return {
        fulfilled: true,
        duplicate: true,
        transactionId: racedTx?.transaction_id,
      }
    }

    return {
      fulfilled: false,
      reason: txErr?.message ?? 'Failed to insert transaction',
    }
  }

  if (providerPaymentId) {
    await admin
      .from('payment_orchestration_orders')
      .update({
        provider_payment_id: providerPaymentId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .eq('tenant_id', tenantId)
  }

  return {
    fulfilled: true,
    duplicate: false,
    transactionId: insertedTx.transaction_id,
  }
}
