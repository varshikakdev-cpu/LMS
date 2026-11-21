/**
 * Marketplace Payment Simulator Orchestrator
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Implements developer/QA-only payment simulation.
 * Permanently locked out of production environments via multi-layer security guards.
 */

import 'server-only'
import { assertSimulatorAllowed } from '@/lib/payments/simulator/guard'
import { assertSalesOpen } from '@/lib/billing/sales-gate'
import { createAdminClient } from '@/lib/supabase/admin'
import { fulfillMarketplaceOrder } from './fulfillment-service'
import { refundMarketplaceOrder } from './refund-service'
import type { SimulatedPaymentScenario, MarketplaceOrderStatus } from './types'

export interface SimulatePaymentParams {
  orderId: string
  scenario: SimulatedPaymentScenario
  callerUserId: string
  callerRole: string
}

export interface SimulationResult {
  success: boolean
  orderId: string
  scenario: SimulatedPaymentScenario
  newOrderStatus: MarketplaceOrderStatus
  transactionId?: number
  error?: string
}

/**
 * Executes a simulated payment scenario for an active marketplace order.
 * Strictly forbidden in production environments.
 */
export async function executeMarketplacePaymentSimulation(
  params: SimulatePaymentParams
): Promise<SimulationResult> {
  const { orderId, scenario, callerUserId, callerRole } = params

  // 1. Production Lockout Assertion
  // Throws SecurityViolationError if in production or toggle is off
  assertSimulatorAllowed()

  const admin = createAdminClient()

  // 2. Fetch order
  const { data: order, error: orderErr } = await admin
    .from('marketplace_orders')
    .select('*')
    .eq('id', orderId)
    .single()

  if (orderErr || !order) {
    return {
      success: false,
      orderId,
      scenario,
      newOrderStatus: 'failed',
      error: `Order #${orderId} not found.`,
    }
  }

  const now = new Date().toISOString()

  // 3. Handle Scenario Transitions
  switch (scenario) {
    case 'success': {
      if (order.status !== 'awaiting_payment' && order.status !== 'processing') {
        return {
          success: false,
          orderId,
          scenario,
          newOrderStatus: order.status as MarketplaceOrderStatus,
          error: `Cannot simulate payment for order in state "${order.status}".`,
        }
      }

      if (order.tenant_id) {
        await assertSalesOpen(order.tenant_id, {
          kind: 'transaction',
          userId: order.buyer_id,
          paymentProvider: 'simulator',
        }, admin)
      }

      // Create a transaction record in transactions table
      const { data: tx } = await admin
        .from('transactions')
        .insert({
          user_id: order.buyer_id,
          amount: order.total_amount,
          currency: order.currency.toLowerCase(),
          payment_method: 'simulated_card',
          status: 'successful',
          transaction_date: now,
          provider_metadata: {
            simulated_provider: 'simulator',
            simulated_scenario: 'success',
            simulated_by_user_id: callerUserId,
            simulated_role: callerRole,
            order_id: orderId,
          },
        })
        .select('transaction_id')
        .single()

      const transactionId = tx?.transaction_id || null

      // Authoritative Entitlement Fulfillment
      const fulfillmentRes = await fulfillMarketplaceOrder({
        orderId,
        transactionId,
      })

      if (!fulfillmentRes.success) {
        return {
          success: false,
          orderId,
          scenario,
          newOrderStatus: 'failed',
          error: fulfillmentRes.error || 'Fulfillment failed during payment simulation.',
        }
      }

      return {
        success: true,
        orderId,
        scenario: 'success',
        newOrderStatus: 'completed',
        transactionId: transactionId || undefined,
      }
    }

    case 'decline': {
      await admin
        .from('marketplace_orders')
        .update({
          status: 'failed',
          updated_at: now,
          metadata: {
            ...(order.metadata || {}),
            failure_reason: 'Simulated card decline: Insufficient funds (test scenario).',
            simulated_scenario: 'decline',
            simulated_at: now,
          },
        })
        .eq('id', orderId)

      return {
        success: true,
        orderId,
        scenario: 'decline',
        newOrderStatus: 'failed',
      }
    }

    case 'user_cancel': {
      await admin
        .from('marketplace_orders')
        .update({
          status: 'cancelled',
          updated_at: now,
          metadata: {
            ...(order.metadata || {}),
            cancellation_reason: 'User cancelled simulated payment flow.',
            simulated_scenario: 'user_cancel',
            simulated_at: now,
          },
        })
        .eq('id', orderId)

      return {
        success: true,
        orderId,
        scenario: 'user_cancel',
        newOrderStatus: 'cancelled',
      }
    }

    case 'timeout': {
      await admin
        .from('marketplace_orders')
        .update({
          status: 'expired',
          updated_at: now,
          metadata: {
            ...(order.metadata || {}),
            expiry_reason: 'Checkout session expired (simulated timeout).',
            simulated_scenario: 'timeout',
            simulated_at: now,
          },
        })
        .eq('id', orderId)

      return {
        success: true,
        orderId,
        scenario: 'timeout',
        newOrderStatus: 'expired',
      }
    }

    case 'full_refund': {
      const refundRes = await refundMarketplaceOrder({
        orderId,
        type: 'full',
        reason: 'Simulated full refund',
        actorId: callerUserId,
      })

      if (!refundRes.success) {
        return {
          success: false,
          orderId,
          scenario,
          newOrderStatus: order.status as MarketplaceOrderStatus,
          error: refundRes.error,
        }
      }

      return {
        success: true,
        orderId,
        scenario: 'full_refund',
        newOrderStatus: 'refunded',
      }
    }

    case 'partial_refund': {
      const refundRes = await refundMarketplaceOrder({
        orderId,
        type: 'partial',
        reason: 'Simulated partial refund',
        actorId: callerUserId,
      })

      if (!refundRes.success) {
        return {
          success: false,
          orderId,
          scenario,
          newOrderStatus: order.status as MarketplaceOrderStatus,
          error: refundRes.error,
        }
      }

      return {
        success: true,
        orderId,
        scenario: 'partial_refund',
        newOrderStatus: 'partially_refunded',
      }
    }

    default:
      return {
        success: false,
        orderId,
        scenario,
        newOrderStatus: order.status as MarketplaceOrderStatus,
        error: `Unknown simulation scenario "${scenario}".`,
      }
  }
}
