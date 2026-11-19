/**
 * Payment Simulator Orchestrator Service
 * Milestone 1 Slice 1.3
 *
 * Bridges developer UI scenarios with the provider-neutral state machine,
 * enforcing production lockouts, identity verification, and price derivation.
 */

import 'server-only'
import { assertSimulatorAllowed } from './guard'
import { assertAuthorizedSimulatorCaller } from './auth'
import { resolveItemPricing, createTransactionSession, executeTransactionTransition } from '../state-machine/service'
import type { SimulatorScenario, TransactionEvent, TransitionResult, ItemPricingDetails } from '../state-machine/types'

export interface SimulatedCheckoutSession {
  transactionId: number
  status: string
  pricing: ItemPricingDetails
  simulatedProvider: 'simulator'
  environment: 'development' | 'test'
}

/**
 * Initiates a simulated checkout session for a product or plan.
 * Resolves pricing server-side and prevents caller-supplied amounts.
 */
export async function startSimulatedCheckout(params: {
  productId?: number
  planId?: number
  idempotencyKey?: string
}): Promise<SimulatedCheckoutSession> {
  // Production lockout & caller authorization
  assertSimulatorAllowed()
  const caller = await assertAuthorizedSimulatorCaller()

  // Authoritative server-side pricing resolution
  const pricing = await resolveItemPricing({
    productId: params.productId,
    planId: params.planId,
    tenantId: caller.tenantId,
  })

  // Create pending transaction record
  const session = await createTransactionSession({
    userId: caller.userId,
    tenantId: caller.tenantId,
    pricing,
    paymentProvider: 'simulator',
    paymentMethod: 'simulated_card',
    idempotencyKey: params.idempotencyKey,
    metadata: {
      simulated_by_user_id: caller.userId,
      simulated_role: caller.role,
      created_at: new Date().toISOString(),
    },
  })

  return {
    transactionId: session.transactionId,
    status: session.status,
    pricing: session.pricing,
    simulatedProvider: 'simulator',
    environment: process.env.CI === 'true' ? 'test' : 'development',
  }
}

/**
 * Triggers a simulated scenario on a transaction session.
 */
export async function triggerSimulatedScenario(params: {
  transactionId: number
  scenario: SimulatorScenario
  refundAmount?: number
  idempotencyKey?: string
  reason?: string
}): Promise<TransitionResult> {
  // Production lockout & caller authorization
  assertSimulatorAllowed()
  const caller = await assertAuthorizedSimulatorCaller()

  // Map high-level UI scenario to canonical state machine event
  const scenarioToEventMap: Record<SimulatorScenario, TransactionEvent> = {
    success: 'succeed',
    decline: 'fail',
    processing_delay: 'process',
    user_cancel: 'cancel',
    timeout: 'expire',
    full_refund: 'refund',
    partial_refund: 'partial_refund',
  }

  const event = scenarioToEventMap[params.scenario]
  if (!event) {
    throw new Error(`Invalid simulator scenario: '${params.scenario}'`)
  }

  return executeTransactionTransition({
    transactionId: params.transactionId,
    event,
    actor: {
      userId: caller.userId,
      role: caller.role,
      tenantId: caller.tenantId,
    },
    idempotencyKey: params.idempotencyKey,
    refundAmount: params.refundAmount,
    reason: params.reason || `Simulated scenario: ${params.scenario}`,
    metadata: {
      simulated_scenario: params.scenario,
      executed_at: new Date().toISOString(),
    },
  })
}
