/**
 * Marketplace Entitlement Fulfillment & Cross-Tenant Access Tests
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Verifies idempotent entitlement issuance, student enrollment synchronization,
 * scoped learner membership (role = 'student' ONLY), progress preservation, and cart cleanup.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fulfillMarketplaceOrder } from '@/lib/marketplace/fulfillment-service'

// In-memory data store
let mockOrder: any = null
const mockOrderItems: any[] = []
const mockEntitlements: any[] = []
const mockEnrollments: any[] = []
const mockTenantUsers: any[] = []
const mockCartItems: any[] = []
const mockNotifications: any[] = []

vi.mock('@/lib/marketplace/notifications', () => ({
  sendMarketplaceNotification: vi.fn().mockImplementation((payload: any) => {
    mockNotifications.push(payload)
    return Promise.resolve({ success: true })
  }),
}))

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

      if (table === 'courses') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col: string, val: any) => ({
              single: () => ({
                data: { course_id: val, title: 'Operating Systems Principles', status: 'published', deleted_at: null },
                error: null,
              }),
            })),
          }),
        }
      }

      if (table === 'entitlements') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col: string, val: any) => ({
              eq: vi.fn().mockImplementation((col2: string, val2: any) => ({
                eq: vi.fn().mockImplementation((col3: string, val3: any) => ({
                  maybeSingle: () => ({
                    data: mockEntitlements.find(
                      (e) => e.user_id === val && e.course_id === val2 && e.source_type === val3
                    ) || null,
                    error: null,
                  }),
                })),
              })),
            })),
          }),
          insert: vi.fn().mockImplementation((payload: any) => {
            const newEnt = { entitlement_id: mockEntitlements.length + 100, ...payload }
            mockEntitlements.push(newEnt)
            return {
              select: () => ({
                single: () => ({ data: newEnt, error: null }),
              }),
            }
          }),
          update: vi.fn().mockImplementation((payload: any) => ({
            eq: vi.fn().mockImplementation((col: string, val: any) => {
              const e = mockEntitlements.find((x) => x.entitlement_id === val)
              if (e) Object.assign(e, payload)
              return { error: null }
            }),
          })),
        }
      }

      if (table === 'enrollments') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col: string, val: any) => ({
              eq: vi.fn().mockImplementation((col2: string, val2: any) => ({
                maybeSingle: () => ({
                  data: mockEnrollments.find((x) => x.user_id === val && x.course_id === val2) || null,
                  error: null,
                }),
              })),
            })),
          }),
          insert: vi.fn().mockImplementation((payload: any) => {
            mockEnrollments.push({ id: mockEnrollments.length + 1, ...payload })
            return { error: null }
          }),
          update: vi.fn().mockImplementation((payload: any) => ({
            eq: vi.fn().mockImplementation((col: string, val: any) => {
              const row = mockEnrollments.find((x) => x.id === val)
              if (row) Object.assign(row, payload)
              return { error: null }
            }),
          })),
        }
      }

      if (table === 'tenant_users') {
        return {
          insert: vi.fn().mockImplementation((payload: any) => {
            const exists = mockTenantUsers.some(
              (tu) => tu.tenant_id === payload.tenant_id && tu.user_id === payload.user_id
            )
            if (!exists) {
              mockTenantUsers.push(payload)
            }
            return { error: null }
          }),
        }
      }

      if (table === 'marketplace_cart_items') {
        return {
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              in: vi.fn().mockImplementation((col: string, vals: any[]) => {
                for (const v of vals) {
                  const idx = mockCartItems.findIndex((c) => c.listing_id === v)
                  if (idx >= 0) mockCartItems.splice(idx, 1)
                }
                return { error: null }
              }),
            }),
          }),
        }
      }

      return { select: vi.fn().mockReturnThis() }
    },
  }),
}))

describe('Marketplace Entitlement Fulfillment Service', () => {
  beforeEach(() => {
    mockOrderItems.length = 0
    mockEntitlements.length = 0
    mockEnrollments.length = 0
    mockTenantUsers.length = 0
    mockCartItems.length = 0
    mockNotifications.length = 0

    mockOrder = {
      id: 'order-ful-1',
      buyer_id: 'buyer-user-1',
      status: 'awaiting_payment',
      total_amount: 50.00,
      currency: 'USD',
      is_free: false,
      transaction_id: null,
    }

    mockOrderItems.push({
      id: 'item-os-1',
      order_id: 'order-ful-1',
      listing_id: 'listing-os',
      course_id: 301,
      seller_tenant_id: 'tenant-seller-academy',
      status: 'pending',
      entitlement_id: null,
      fulfilled_at: null,
    })

    mockCartItems.push({
      id: 'cart-1',
      user_id: 'buyer-user-1',
      listing_id: 'listing-os',
    })
  })

  it('fulfills completed order by issuing active entitlement and enrollment records', async () => {
    const res = await fulfillMarketplaceOrder({
      orderId: 'order-ful-1',
      transactionId: 9999,
    })

    expect(res.success).toBe(true)
    expect(res.fulfilledCourseIds).toContain(301)
    expect(res.isIdempotentReplay).toBe(false)

    // Verify active entitlement created
    expect(mockEntitlements).toHaveLength(1)
    expect(mockEntitlements[0].user_id).toBe('buyer-user-1')
    expect(mockEntitlements[0].course_id).toBe(301)
    expect(mockEntitlements[0].tenant_id).toBe('tenant-seller-academy')
    expect(mockEntitlements[0].status).toBe('active')
    expect(mockEntitlements[0].source_type).toBe('product')
    expect(mockEntitlements[0].source_id).toBe(9999)

    // Verify enrollment created
    expect(mockEnrollments).toHaveLength(1)
    expect(mockEnrollments[0].user_id).toBe('buyer-user-1')
    expect(mockEnrollments[0].course_id).toBe(301)
    expect(mockEnrollments[0].status).toBe('active')

    // Verify order updated
    expect(mockOrder.status).toBe('completed')
    expect(mockOrder.transaction_id).toBe(9999)

    // Verify item marked fulfilled
    expect(mockOrderItems[0].status).toBe('fulfilled')
    expect(mockOrderItems[0].fulfilled_at).toBeDefined()

    // Verify notification sent
    expect(mockNotifications).toHaveLength(1)
    expect(mockNotifications[0].recipientUserIds).toContain('buyer-user-1')

    // Verify purchased course cleaned up from cart
    expect(mockCartItems).toHaveLength(0)
  })

  it('provisions limited learner membership in seller tenant with role = "student" ONLY', async () => {
    await fulfillMarketplaceOrder({
      orderId: 'order-ful-1',
      transactionId: 9999,
    })

    expect(mockTenantUsers).toHaveLength(1)
    expect(mockTenantUsers[0].tenant_id).toBe('tenant-seller-academy')
    expect(mockTenantUsers[0].user_id).toBe('buyer-user-1')
    expect(mockTenantUsers[0].role).toBe('student') // NEVER teacher or admin
    expect(mockTenantUsers[0].status).toBe('active')
  })

  it('prevents privilege escalation if user already had a learner role', async () => {
    mockTenantUsers.push({
      tenant_id: 'tenant-seller-academy',
      user_id: 'buyer-user-1',
      role: 'student',
      status: 'active',
    })

    await fulfillMarketplaceOrder({
      orderId: 'order-ful-1',
      transactionId: 9999,
    })

    // Membership count stays 1, role remains student
    expect(mockTenantUsers).toHaveLength(1)
    expect(mockTenantUsers[0].role).toBe('student')
  })

  it('guarantees idempotency: re-running fulfillment produces zero duplicate grants', async () => {
    // First run
    await fulfillMarketplaceOrder({ orderId: 'order-ful-1', transactionId: 9999 })
    expect(mockEntitlements).toHaveLength(1)
    expect(mockEnrollments).toHaveLength(1)

    // Second run
    const retryRes = await fulfillMarketplaceOrder({ orderId: 'order-ful-1', transactionId: 9999 })
    expect(retryRes.success).toBe(true)
    expect(retryRes.isIdempotentReplay).toBe(true)

    // Verify no duplicate entitlement or enrollment rows created
    expect(mockEntitlements).toHaveLength(1)
    expect(mockEnrollments).toHaveLength(1)
  })
})
