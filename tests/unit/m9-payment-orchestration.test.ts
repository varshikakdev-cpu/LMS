import crypto from 'node:crypto'
import { describe, expect, it, afterEach } from 'vitest'
import {
  assertEnvironmentCredentialSafety,
  computeMultiSellerSplit,
  isLegalOrderTransition,
} from '@/lib/payments/m9/orchestrator'
import {
  isRazorpaySandboxConfigured,
  verifyRazorpayWebhookSignature,
} from '@/lib/payments/m9/razorpay-adapter'

describe('M9 Payment Orchestration, Razorpay Webhook & Multi-Seller Splits', () => {
  const origKeyId = process.env.RAZORPAY_KEY_ID
  const origKeySecret = process.env.RAZORPAY_KEY_SECRET

  afterEach(() => {
    if (origKeyId === undefined) delete process.env.RAZORPAY_KEY_ID
    else process.env.RAZORPAY_KEY_ID = origKeyId
    if (origKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET
    else process.env.RAZORPAY_KEY_SECRET = origKeySecret
  })

  it('verifies Razorpay HMAC-SHA256 raw-body signatures and supports secret rotation', () => {
    const rawBody = JSON.stringify({ event: 'payment.captured', amount: 49900 })
    const primary = 'whsec_primary_test'
    const secondary = 'whsec_secondary_test'
    const validSig = crypto.createHmac('sha256', secondary).update(rawBody, 'utf8').digest('hex')

    expect(verifyRazorpayWebhookSignature(rawBody, validSig, [primary, secondary])).toBe(true)
    expect(verifyRazorpayWebhookSignature(rawBody + ' ', validSig, [primary, secondary])).toBe(false)
    expect(verifyRazorpayWebhookSignature(rawBody, 'bad-sig', [primary, secondary])).toBe(false)
    expect(verifyRazorpayWebhookSignature(rawBody, null, [primary])).toBe(false)
  })

  it('enforces legal payment order state transitions', () => {
    expect(isLegalOrderTransition('CREATED', 'PENDING_PROVIDER')).toBe(true)
    expect(isLegalOrderTransition('PENDING_PROVIDER', 'CAPTURED')).toBe(true)
    expect(isLegalOrderTransition('CAPTURED', 'PARTIALLY_REFUNDED')).toBe(true)
    expect(isLegalOrderTransition('CANCELLED', 'CAPTURED')).toBe(false)
    expect(isLegalOrderTransition('REFUNDED', 'CAPTURED')).toBe(false)
  })

  it('computes pure integer minor-unit multi-seller splits and rejects mixed currencies', () => {
    const res = computeMultiSellerSplit(
      [
        { courseId: 101, sellerId: 's1', amountMinorUnits: 50000, currency: 'INR' },
        { courseId: 102, sellerId: 's2', amountMinorUnits: 30000, currency: 'INR' },
      ],
      1000 // 10%
    )
    expect(res.totalMinorUnits).toBe(80000)
    expect(res.totalCommissionMinorUnits).toBe(8000)
    expect(res.totalSellerNetMinorUnits).toBe(72000)
    expect(res.splits[0].sellerNetMinorUnits).toBe(45000)
    expect(res.splits[1].sellerNetMinorUnits).toBe(27000)

    expect(() =>
      computeMultiSellerSplit([
        { courseId: 1, sellerId: 's1', amountMinorUnits: 1000, currency: 'INR' },
        { courseId: 2, sellerId: 's2', amountMinorUnits: 1000, currency: 'USD' },
      ])
    ).toThrow(/Mixed currencies/)
  })

  it('blocks credential environment mismatches and fails closed when unconfigured', () => {
    delete process.env.RAZORPAY_KEY_ID
    delete process.env.RAZORPAY_KEY_SECRET
    expect(isRazorpaySandboxConfigured()).toBe(false)

    expect(() =>
      assertEnvironmentCredentialSafety({ mode: 'LIVE', keyId: 'rzp_test_123' })
    ).toThrow()
    expect(() =>
      assertEnvironmentCredentialSafety({ mode: 'SANDBOX', keyId: 'rzp_live_123' })
    ).toThrow()
    expect(() =>
      assertEnvironmentCredentialSafety({ mode: 'SANDBOX', keyId: 'rzp_test_123' })
    ).not.toThrow()
  })
})
