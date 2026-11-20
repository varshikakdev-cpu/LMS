/**
 * Payment Simulator Guard & Scenario Execution Tests
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Verifies multi-layer production lockout guards, developer/QA scenario execution,
 * and confirms that non-success scenarios never grant course access.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isPaymentSimulatorAllowed, assertSimulatorAllowed } from '@/lib/payments/simulator/guard'
import { executeMarketplacePaymentSimulation } from '@/lib/marketplace/simulator-service'

// In-memory order mock
let mockOrder: any = null
let mockFulfillExecuted = false

vi.mock('@/lib/marketplace/fulfillment-service', () => ({
  fulfillMarketplaceOrder: vi.fn().mockImplementation(() => {
    mockFulfillExecuted = true
    return Promise.resolve({ success: true, orderId: mockOrder?.id, fulfilledCourseIds: [101] })
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'marketplace_orders') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((_col: string, _val: any) => ({
              single: () => ({ data: mockOrder, error: null }),
            })),
          }),
          update: vi.fn().mockImplementation((payload: any) => {
            Object.assign(mockOrder, payload)
            return {
              eq: vi.fn().mockReturnValue({ error: null }),
            }
          }),
        }
      }

      if (table === 'transactions') {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: () => ({ data: { transaction_id: 8888 }, error: null }),
            }),
          }),
        }
      }

      return { select: vi.fn().mockReturnThis() }
    },
  }),
}))

describe('Payment Simulator Production Lockout Guard', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.resetModules()
    process.env = { ...originalEnv }
    mockFulfillExecuted = false
    mockOrder = {
      id: 'order-101',
      buyer_id: 'buyer-user-1',
      status: 'awaiting_payment',
      total_amount: 99.00,
      currency: 'USD',
      metadata: {},
    }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('permanently locks out simulator when NODE_ENV === "production"', () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'production'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true'

    expect(isPaymentSimulatorAllowed()).toBe(false)
    expect(() => assertSimulatorAllowed()).toThrow('SECURITY VIOLATION')
  })

  it('permanently locks out simulator when ENABLE_PAYMENT_SIMULATOR !== "true"', () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'development'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'false'

    expect(isPaymentSimulatorAllowed()).toBe(false)
    expect(() => assertSimulatorAllowed()).toThrow('ENABLE_PAYMENT_SIMULATOR')
  })

  it('locks out simulator on commercial production domains', () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'development'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true'
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.maktlearning.com'

    expect(isPaymentSimulatorAllowed()).toBe(false)
  })

  it('allows simulator strictly in development or test with feature flag enabled', () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'test'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true'
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000'

    expect(isPaymentSimulatorAllowed()).toBe(true)
    expect(() => assertSimulatorAllowed()).not.toThrow()
  })

  it('successfully simulates "success" scenario, creates transaction, and fulfills entitlement', async () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'test'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true'

    const result = await executeMarketplacePaymentSimulation({
      orderId: 'order-101',
      scenario: 'success',
      callerUserId: 'qa-tester-1',
      callerRole: 'qa_engineer',
    })

    expect(result.success).toBe(true)
    expect(result.newOrderStatus).toBe('completed')
    expect(result.transactionId).toBe(8888)
    expect(mockFulfillExecuted).toBe(true)
  })

  it('simulates "decline" scenario: sets order to failed and grants ZERO entitlements', async () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'test'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true'

    const result = await executeMarketplacePaymentSimulation({
      orderId: 'order-101',
      scenario: 'decline',
      callerUserId: 'qa-tester-1',
      callerRole: 'qa_engineer',
    })

    expect(result.success).toBe(true)
    expect(result.newOrderStatus).toBe('failed')
    expect(mockOrder.status).toBe('failed')
    expect(mockOrder.metadata.failure_reason).toContain('Insufficient funds')
    // Crucial: Fulfillment must NOT have executed
    expect(mockFulfillExecuted).toBe(false)
  })

  it('simulates "user_cancel" scenario: sets order to cancelled without issuing entitlement', async () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'test'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true'

    const result = await executeMarketplacePaymentSimulation({
      orderId: 'order-101',
      scenario: 'user_cancel',
      callerUserId: 'qa-tester-1',
      callerRole: 'qa_engineer',
    })

    expect(result.success).toBe(true)
    expect(result.newOrderStatus).toBe('cancelled')
    expect(mockOrder.status).toBe('cancelled')
    expect(mockFulfillExecuted).toBe(false)
  })

  it('simulates "timeout" scenario: sets order to expired without issuing entitlement', async () => {
    ;(process.env as Record<string, string>).NODE_ENV = 'test'
    process.env.ENABLE_PAYMENT_SIMULATOR = 'true'

    const result = await executeMarketplacePaymentSimulation({
      orderId: 'order-101',
      scenario: 'timeout',
      callerUserId: 'qa-tester-1',
      callerRole: 'qa_engineer',
    })

    expect(result.success).toBe(true)
    expect(result.newOrderStatus).toBe('expired')
    expect(mockOrder.status).toBe('expired')
    expect(mockFulfillExecuted).toBe(false)
  })
})
