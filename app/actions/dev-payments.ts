'use server'

/**
 * Development Payment Simulator Server Actions
 * Milestone 1 Slice 1.3
 *
 * Provides strictly isolated server actions for the development-only
 * Payment Simulator Drawer and automated QA tests.
 */

import { startSimulatedCheckout, triggerSimulatedScenario } from '@/lib/payments/simulator/service'
import { isPaymentSimulatorAllowed, assertSimulatorAllowed } from '@/lib/payments/simulator/guard'
import { assertAuthorizedSimulatorCaller } from '@/lib/payments/simulator/auth'
import { createAdminClient } from '@/lib/supabase/admin'
import type { SimulatorScenario, TransitionResult, ItemPricingDetails } from '@/lib/payments/state-machine/types'

export type ActionResult<T = unknown> =
  | { success: true; data: T }
  | { success: false; error: string; code?: string }

/**
 * Initiates a simulated checkout session.
 */
export async function initiateSimulatedCheckout(params: {
  productId?: number
  planId?: number
  idempotencyKey?: string
}): Promise<ActionResult<{ transactionId: number; status: string; pricing: ItemPricingDetails }>> {
  try {
    assertSimulatorAllowed()
    const session = await startSimulatedCheckout(params)
    return { success: true, data: session }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to initiate simulated checkout'
    return { success: false, error: message }
  }
}

/**
 * Executes a simulated payment scenario.
 */
export async function executeSimulatedPayment(params: {
  transactionId: number
  scenario: SimulatorScenario
  refundAmount?: number
  idempotencyKey?: string
}): Promise<ActionResult<TransitionResult>> {
  try {
    assertSimulatorAllowed()
    const result = await triggerSimulatedScenario(params)
    return { success: true, data: result }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to execute simulated payment'
    return { success: false, error: message }
  }
}

/**
 * Checks current transaction state and entitlement status.
 */
export async function getSimulatedTransactionStatus(transactionId: number): Promise<
  ActionResult<{
    transactionId: number
    status: string
    amount: number
    currency: string
    refundedAmount: number
    entitlementsCount: number
    auditLog: unknown[]
  }>
> {
  try {
    assertSimulatorAllowed()
    const caller = await assertAuthorizedSimulatorCaller()
    const supabase = createAdminClient()

    const { data: tx, error: txError } = await supabase
      .from('transactions')
      .select('transaction_id, status, amount, currency, refunded_amount, provider_metadata, tenant_id, user_id, product_id, plan_id')
      .eq('transaction_id', transactionId)
      .eq('tenant_id', caller.tenantId)
      .single()

    if (txError || !tx) {
      return { success: false, error: 'Transaction not found' }
    }

    const { count: entitlementsCount } = await supabase
      .from('entitlements')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', tx.user_id)
      .eq('tenant_id', tx.tenant_id)
      .eq('status', 'active')

    return {
      success: true,
      data: {
        transactionId: tx.transaction_id,
        status: tx.provider_metadata?.simulated_status || tx.status,
        amount: Number(tx.amount),
        currency: tx.currency,
        refundedAmount: Number(tx.refunded_amount || 0),
        entitlementsCount: entitlementsCount || 0,
        auditLog: Array.isArray(tx.provider_metadata?.audit_log) ? tx.provider_metadata.audit_log : [],
      },
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to query transaction status'
    return { success: false, error: message }
  }
}
