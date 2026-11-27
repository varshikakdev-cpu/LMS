export const PAYMENT_ORDER_STATES = [
  'CREATED',
  'PENDING_PROVIDER',
  'AUTHORIZED',
  'CAPTURED',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'DISPUTED',
  'RECONCILIATION_REQUIRED',
] as const

export type PaymentOrderState = (typeof PAYMENT_ORDER_STATES)[number]

export type PaymentEnvironmentMode = 'SIMULATED' | 'SANDBOX' | 'LIVE'

const LEGAL_TRANSITIONS: Record<PaymentOrderState, readonly PaymentOrderState[]> = {
  CREATED: ['PENDING_PROVIDER', 'CANCELLED', 'FAILED'],
  PENDING_PROVIDER: ['AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'RECONCILIATION_REQUIRED'],
  AUTHORIZED: ['CAPTURED', 'FAILED', 'CANCELLED', 'RECONCILIATION_REQUIRED'],
  CAPTURED: ['PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED', 'RECONCILIATION_REQUIRED'],
  PARTIALLY_REFUNDED: ['PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED'],
  DISPUTED: ['CAPTURED', 'REFUNDED', 'RECONCILIATION_REQUIRED'],
  FAILED: [],
  CANCELLED: [],
  REFUNDED: [],
  RECONCILIATION_REQUIRED: [],
}

export function isLegalOrderTransition(
  from: PaymentOrderState,
  to: PaymentOrderState
): boolean {
  return LEGAL_TRANSITIONS[from].includes(to)
}

export interface SellerLineItemInput {
  courseId: number
  sellerId: string
  amountMinorUnits: number
  currency: string
}

export interface SellerLineSplit {
  courseId: number
  sellerId: string
  grossMinorUnits: number
  commissionMinorUnits: number
  sellerNetMinorUnits: number
  currency: string
}

/**
 * Pure integer minor-unit multi-seller split calculation (zero binary float drift).
 * Commission defaults to 0 bps unless explicitly configured by an approved policy.
 */
export function computeMultiSellerSplit(
  items: SellerLineItemInput[],
  commissionBps = 0
): {
  totalMinorUnits: number
  totalCommissionMinorUnits: number
  totalSellerNetMinorUnits: number
  splits: SellerLineSplit[]
} {
  if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 10_000) {
    throw new Error('Invalid commission basis points')
  }
  if (items.length === 0) {
    throw new Error('At least one line item is required')
  }

  const baseCurrency = items[0].currency
  let totalMinorUnits = 0
  let totalCommissionMinorUnits = 0
  let totalSellerNetMinorUnits = 0
  const splits: SellerLineSplit[] = []

  for (const item of items) {
    if (!Number.isInteger(item.amountMinorUnits) || item.amountMinorUnits <= 0) {
      throw new Error('Line item amount must be a positive integer in minor units')
    }
    if (item.currency !== baseCurrency) {
      throw new Error('Mixed currencies in a single order are not permitted')
    }
    const commission = Math.floor((item.amountMinorUnits * commissionBps) / 10_000)
    const net = item.amountMinorUnits - commission
    totalMinorUnits += item.amountMinorUnits
    totalCommissionMinorUnits += commission
    totalSellerNetMinorUnits += net
    splits.push({
      courseId: item.courseId,
      sellerId: item.sellerId,
      grossMinorUnits: item.amountMinorUnits,
      commissionMinorUnits: commission,
      sellerNetMinorUnits: net,
      currency: item.currency,
    })
  }

  return {
    totalMinorUnits,
    totalCommissionMinorUnits,
    totalSellerNetMinorUnits,
    splits,
  }
}

export function assertEnvironmentCredentialSafety(params: {
  mode: PaymentEnvironmentMode
  keyId: string
}): void {
  const key = params.keyId.trim()
  const isTestKey = key.startsWith('rzp_test_') || key.startsWith('sk_test_') || key.startsWith('pk_test_')
  const isLiveKey = key.startsWith('rzp_live_') || key.startsWith('sk_live_') || key.startsWith('pk_live_')

  if (params.mode === 'LIVE' && isTestKey) {
    throw new Error('Sandbox/test credentials cannot be used in LIVE mode')
  }
  if ((params.mode === 'SANDBOX' || params.mode === 'SIMULATED') && isLiveKey) {
    throw new Error('Live merchant credentials cannot be used in SANDBOX or SIMULATED mode')
  }
}
