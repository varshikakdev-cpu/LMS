/**
 * Provider-Neutral Payment & Entitlement State Machine Transitions
 * Milestone 1 Slice 1.3
 *
 * Implements legal state transition validation and transition invariants.
 */

import type { TransactionStatus, TransactionEvent } from './types'

export class IllegalStateTransitionError extends Error {
  constructor(
    public readonly fromStatus: TransactionStatus,
    public readonly event: TransactionEvent,
    message?: string
  ) {
    super(message || `Illegal transaction transition: cannot apply event '${event}' to status '${fromStatus}'`)
    this.name = 'IllegalStateTransitionError'
  }
}

export class RefundValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RefundValidationError'
  }
}

/**
 * Canonical mapping of permitted forward state transitions.
 * Terminal states (failed, cancelled, expired, refunded) have empty transition arrays.
 */
export const PERMITTED_TRANSITIONS: Record<TransactionStatus, Partial<Record<TransactionEvent, TransactionStatus>>> = {
  initiated: {
    process: 'processing',
    succeed: 'successful',
    fail: 'failed',
    cancel: 'cancelled',
    expire: 'expired',
  },
  processing: {
    succeed: 'successful',
    fail: 'failed',
    expire: 'expired',
  },
  successful: {
    refund: 'refunded',
    partial_refund: 'partially_refunded',
  },
  partially_refunded: {
    partial_refund: 'partially_refunded',
    refund: 'refunded',
  },
  failed: {},
  cancelled: {},
  expired: {},
  refunded: {},
}

/**
 * Checks whether an event can legally be applied to the current transaction status.
 */
export function canTransition(currentStatus: TransactionStatus, event: TransactionEvent): boolean {
  return Boolean(PERMITTED_TRANSITIONS[currentStatus]?.[event])
}

/**
 * Calculates the next status given current status and event, enforcing legal transition rules.
 */
export function getNextStatus(
  currentStatus: TransactionStatus,
  event: TransactionEvent,
  refundParams?: {
    totalAmount: number
    alreadyRefunded: number
    refundAttemptAmount: number
  }
): TransactionStatus {
  const transitionMap = PERMITTED_TRANSITIONS[currentStatus]
  const nextTarget = transitionMap?.[event]

  if (!nextTarget) {
    throw new IllegalStateTransitionError(currentStatus, event)
  }

  // Handle refund-specific calculations
  if (event === 'refund') {
    if (currentStatus !== 'successful' && currentStatus !== 'partially_refunded') {
      throw new RefundValidationError('Full refund can only be applied to a successful or partially refunded transaction')
    }
    return 'refunded'
  }

  if (event === 'partial_refund') {
    if (!refundParams) {
      throw new RefundValidationError('Refund parameters required for partial refund')
    }

    const { totalAmount, alreadyRefunded, refundAttemptAmount } = refundParams
    if (refundAttemptAmount <= 0) {
      throw new RefundValidationError('Refund amount must be greater than zero')
    }

    const remainingRefundable = Math.round((totalAmount - alreadyRefunded) * 100) / 100
    if (refundAttemptAmount > remainingRefundable) {
      throw new RefundValidationError(
        `Refund amount (${refundAttemptAmount}) exceeds remaining refundable balance (${remainingRefundable})`
      )
    }

    const newRefundedTotal = Math.round((alreadyRefunded + refundAttemptAmount) * 100) / 100
    // If the partial refund completes the entire remaining amount, transition to 'refunded'
    if (newRefundedTotal >= totalAmount) {
      return 'refunded'
    }

    return 'partially_refunded'
  }

  return nextTarget
}
