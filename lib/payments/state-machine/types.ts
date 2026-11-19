/**
 * Provider-Neutral Payment & Entitlement State Machine Types
 * Milestone 1 Slice 1.3
 *
 * Defines the canonical states, legal events, transitions, and audit records
 * for financial transactions, course entitlements, and student enrollments.
 */

export type TransactionStatus =
  | 'initiated'
  | 'processing'
  | 'successful'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'refunded'
  | 'partially_refunded'

export type TransactionEvent =
  | 'initiate'
  | 'process'
  | 'succeed'
  | 'fail'
  | 'cancel'
  | 'expire'
  | 'refund'
  | 'partial_refund'

export type SimulatorScenario =
  | 'success'
  | 'decline'
  | 'processing_delay'
  | 'user_cancel'
  | 'timeout'
  | 'full_refund'
  | 'partial_refund'

export interface StateMachineAuditEvent {
  event: TransactionEvent
  fromStatus: TransactionStatus
  toStatus: TransactionStatus
  timestamp: string
  actorId: string
  actorRole: string
  idempotencyKey?: string
  reason?: string
  refundAmount?: number
  metadata?: Record<string, unknown>
}

export interface TransitionParams {
  transactionId: number
  event: TransactionEvent
  actor: {
    userId: string
    role: string
    tenantId: string
  }
  idempotencyKey?: string
  refundAmount?: number
  reason?: string
  metadata?: Record<string, unknown>
}

export interface TransitionResult {
  success: boolean
  transactionId: number
  previousStatus: TransactionStatus
  currentStatus: TransactionStatus
  entitlementAction: 'granted' | 'revoked' | 'none'
  courseIds: number[]
  enrollmentAction: 'enrolled' | 'none'
  isIdempotentReplay: boolean
  refundedAmount: number
  remainingAmount: number
  error?: string
}

export interface ItemPricingDetails {
  itemType: 'product' | 'plan'
  itemId: number
  title: string
  price: number
  currency: string
  tenantId: string
  courseIds: number[]
}
