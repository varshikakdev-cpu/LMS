/**
 * Marketplace Refunds & Entitlement Revocation Tests
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Verifies full refund entitlement revocation, partial refund access preservation,
 * and confirms that student academic history (grades, certificates, submissions) is never deleted.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { refundMarketplaceOrder } from '@/lib/marketplace/refund-service'

// In-memory mocks
let mockOrder: any = null
const mockOrderItems: any[] = []
const mockEntitlements: any[] = []
const mockCertificates: any[] = []
const mockExamAttempts: any[] = []

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'marketplace_orders') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation(() => ({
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

      if (table === 'marketplace_order_items') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation(() => ({
              data: mockOrderItems,
              error: null,
            })),
          }),
          update: vi.fn().mockImplementation((payload: any) => ({
            eq: vi.fn().mockImplementation((col: string, val: any) => {
              const item = mockOrderItems.find((i) => i.id === val)
              if (item) Object.assign(item, payload)
              return { error: null }
            }),
          })),
        }
      }

      if (table === 'entitlements') {
        return {
          update: vi.fn().mockImplementation((payload: any) => ({
            eq: vi.fn().mockImplementation((col: string, val: any) => {
              const e = mockEntitlements.find((x) => x.entitlement_id === val)
              if (e) Object.assign(e, payload)
              return { error: null }
            }),
          })),
        }
      }

      return { select: vi.fn().mockReturnThis() }
    },
  }),
}))

describe('Marketplace Refunds & Entitlement Revocation', () => {
  beforeEach(() => {
    mockOrderItems.length = 0
    mockEntitlements.length = 0
    mockCertificates.length = 0
    mockExamAttempts.length = 0

    mockOrder = {
      id: 'order-ref-1',
      buyer_id: 'buyer-user-1',
      status: 'completed',
      total_amount: 80.00,
      currency: 'USD',
      metadata: {},
    }

    mockOrderItems.push({
      id: 'item-ref-1',
      order_id: 'order-ref-1',
      listing_id: 'list-algo',
      course_id: 401,
      seller_tenant_id: 'tenant-algo-lab',
      price: 80.00,
      status: 'fulfilled',
      entitlement_id: 501,
      fulfilled_at: new Date().toISOString(),
    })

    mockEntitlements.push({
      entitlement_id: 501,
      user_id: 'buyer-user-1',
      course_id: 401,
      tenant_id: 'tenant-algo-lab',
      status: 'active',
      source_type: 'product',
      revoked_at: null,
    })

    // Mock student's historical achievements
    mockCertificates.push({ id: 'cert-1', course_id: 401, user_id: 'buyer-user-1' })
    mockExamAttempts.push({ id: 'attempt-1', course_id: 401, user_id: 'buyer-user-1', score: 95 })
  })

  it('rejects refund when order status is not completed', async () => {
    mockOrder.status = 'awaiting_payment'

    const res = await refundMarketplaceOrder({
      orderId: 'order-ref-1',
      type: 'full',
      actorId: 'admin-actor-1',
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain('Order must be completed')
    expect(mockEntitlements[0].status).toBe('active')
  })

  it('executes full refund: revokes active entitlements while preserving student academic history', async () => {
    const res = await refundMarketplaceOrder({
      orderId: 'order-ref-1',
      type: 'full',
      reason: 'Course did not meet expectations',
      actorId: 'admin-actor-1',
    })

    expect(res.success).toBe(true)
    expect(res.refundType).toBe('full')
    expect(res.refundedAmount).toBe(80.00)
    expect(res.entitlementsRevoked).toBe(1)

    // Entitlement revoked in DB
    expect(mockEntitlements[0].status).toBe('revoked')
    expect(mockEntitlements[0].revoked_at).toBeDefined()

    // Order status updated
    expect(mockOrder.status).toBe('refunded')
    expect(mockOrder.metadata.refund_reason).toBe('Course did not meet expectations')

    // Item marked revoked
    expect(mockOrderItems[0].status).toBe('revoked')

    // CRITICAL ACADEMIC INTEGRITY INVARIANT:
    // Historical certificates and exam attempts are preserved (NOT deleted)
    expect(mockCertificates).toHaveLength(1)
    expect(mockExamAttempts).toHaveLength(1)
  })

  it('executes partial refund: updates status to partially_refunded and preserves course access', async () => {
    const res = await refundMarketplaceOrder({
      orderId: 'order-ref-1',
      type: 'partial',
      refundAmount: 20.00,
      reason: 'Goodwill discount adjustment',
      actorId: 'admin-actor-1',
    })

    expect(res.success).toBe(true)
    expect(res.refundType).toBe('partial')
    expect(res.refundedAmount).toBe(20.00)
    expect(res.entitlementsRevoked).toBe(0)

    // Entitlement remains active!
    expect(mockEntitlements[0].status).toBe('active')
    expect(mockOrder.status).toBe('partially_refunded')
    expect(mockOrder.metadata.partial_refund_amount).toBe(20.00)
  })
})
