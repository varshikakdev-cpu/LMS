/**
 * Marketplace Refund Service
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Implements authoritative refund processing for marketplace orders.
 * Preserves academic history (exam attempts, submissions, certificates)
 * while revoking commercial entitlements upon full refund.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

export interface RefundMarketplaceOrderParams {
  orderId: string
  type: 'full' | 'partial'
  refundAmount?: number
  reason?: string
  actorId: string
}

export interface RefundResult {
  success: boolean
  orderId: string
  refundType: 'full' | 'partial'
  refundedAmount: number
  entitlementsRevoked: number
  error?: string
}

/**
 * Executes a refund on a completed marketplace order.
 */
export async function refundMarketplaceOrder(
  params: RefundMarketplaceOrderParams
): Promise<RefundResult> {
  const { orderId, type, refundAmount, reason, actorId } = params
  const admin = createAdminClient()

  // 1. Fetch order
  const { data: order, error: orderErr } = await admin
    .from('marketplace_orders')
    .select('*')
    .eq('id', orderId)
    .single()

  if (orderErr || !order) {
    return {
      success: false,
      orderId,
      refundType: type,
      refundedAmount: 0,
      entitlementsRevoked: 0,
      error: `Order #${orderId} not found.`,
    }
  }

  // 2. State validation: can only refund completed orders
  if (order.status !== 'completed' && order.status !== 'partially_refunded') {
    return {
      success: false,
      orderId,
      refundType: type,
      refundedAmount: 0,
      entitlementsRevoked: 0,
      error: `Cannot refund order with status "${order.status}". Order must be completed.`,
    }
  }

  // 3. Fetch order items
  const { data: items } = await admin
    .from('marketplace_order_items')
    .select('*')
    .eq('order_id', orderId)

  const orderItems = items || []
  const now = new Date().toISOString()
  let revokedCount = 0

  if (type === 'full') {
    // Full refund: Revoke all active entitlements issued under this order
    for (const item of orderItems) {
      if (item.entitlement_id) {
        await admin
          .from('entitlements')
          .update({
            status: 'revoked',
            revoked_at: now,
          })
          .eq('entitlement_id', item.entitlement_id)

        revokedCount++
      } else {
        // Fallback match by user and course
        await admin
          .from('entitlements')
          .update({
            status: 'revoked',
            revoked_at: now,
          })
          .eq('user_id', order.buyer_id)
          .eq('course_id', item.course_id)
          .eq('status', 'active')

        revokedCount++
      }

      // Mark line item revoked
      await admin
        .from('marketplace_order_items')
        .update({ status: 'revoked' })
        .eq('id', item.id)
    }

    // Update order status to refunded
    await admin
      .from('marketplace_orders')
      .update({
        status: 'refunded',
        updated_at: now,
        metadata: {
          ...(order.metadata || {}),
          refund_reason: reason || 'Full refund requested',
          refunded_by: actorId,
          refunded_at: now,
        },
      })
      .eq('id', orderId)

    return {
      success: true,
      orderId,
      refundType: 'full',
      refundedAmount: Number(order.total_amount),
      entitlementsRevoked: revokedCount,
    }
  }

  // Partial refund: Keeps commercial access active per platform policy
  const partialAmount = refundAmount || Math.round((Number(order.total_amount) / 2) * 100) / 100

  await admin
    .from('marketplace_orders')
    .update({
      status: 'partially_refunded',
      updated_at: now,
      metadata: {
        ...(order.metadata || {}),
        partial_refund_amount: partialAmount,
        refund_reason: reason || 'Partial goodwill refund',
        refunded_by: actorId,
        refunded_at: now,
      },
    })
    .eq('id', orderId)

  return {
    success: true,
    orderId,
    refundType: 'partial',
    refundedAmount: partialAmount,
    entitlementsRevoked: 0,
  }
}
