/**
 * Marketplace Checkout & Server Pricing Engine Tests
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Verifies server-side authoritative pricing, minor currency units calculation,
 * order state creation, zero-cost immediate fulfillment, and idempotency guarantees.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createMarketplaceOrder } from '@/lib/marketplace/checkout-service'

// In-memory mock store
const mockOrders: any[] = []
const mockOrderItems: any[] = []
let mockCartData: any = { items: [] }
let mockFulfillResult: any = { success: true }

vi.mock('@/lib/marketplace/cart-service', () => ({
  getCart: vi.fn().mockImplementation(() => Promise.resolve(mockCartData)),
}))

vi.mock('@/lib/marketplace/fulfillment-service', () => ({
  fulfillMarketplaceOrder: vi.fn().mockImplementation(() => Promise.resolve(mockFulfillResult)),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'marketplace_orders') {
        const queryChain: any = {
          select: vi.fn().mockImplementation(() => queryChain),
          eq: vi.fn().mockImplementation((col: string, val: any) => {
            if (col === 'id') {
              queryChain.singleData = mockOrders.find((o) => o.id === val) || null
            }
            if (col === 'buyer_id') {
              queryChain.buyerId = val
            }
            if (col === 'idempotency_key') {
              queryChain.singleData = mockOrders.find(
                (o) => o.buyer_id === queryChain.buyerId && o.idempotency_key === val
              ) || null
            }
            return queryChain
          }),
          maybeSingle: vi.fn().mockImplementation(() => ({
            data: queryChain.singleData || null,
            error: null,
          })),
          single: vi.fn().mockImplementation(() => ({
            data: queryChain.singleData || null,
            error: null,
          })),
          insert: vi.fn().mockImplementation((payload: any) => {
            const newOrder = {
              id: `order-${Date.now()}`,
              ...payload,
            }
            mockOrders.push(newOrder)
            return {
              select: () => ({
                single: () => ({ data: newOrder, error: null }),
              }),
            }
          }),
        }
        return queryChain
      }

      if (table === 'marketplace_order_items') {
        const queryChain: any = {
          select: vi.fn().mockImplementation(() => queryChain),
          eq: vi.fn().mockImplementation((col: string, val: any) => {
            if (col === 'order_id') {
              queryChain.data = mockOrderItems.filter((i) => i.order_id === val)
            }
            return queryChain
          }),
          insert: vi.fn().mockImplementation((payloads: any[]) => {
            const items = payloads.map((p, idx) => ({ id: `item-${Date.now()}-${idx}`, ...p }))
            mockOrderItems.push(...items)
            return {
              select: () => ({ data: items, error: null }),
            }
          }),
        }
        return queryChain
      }

      if (table === 'courses') {
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockReturnValue({ data: [{ course_id: 101, title: 'Calculus I' }], error: null }),
          }),
        }
      }

      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockReturnValue({ data: [{ id: 'tenant-a', name: 'Open Science Academy' }], error: null }),
          }),
        }
      }

      return { select: vi.fn().mockReturnThis() }
    },
  }),
}))

describe('Marketplace Checkout & Authoritative Server Pricing', () => {
  beforeEach(() => {
    mockOrders.length = 0
    mockOrderItems.length = 0
    mockCartData = {
      items: [],
      item_count: 0,
      total_amount: 0,
      currency: 'USD',
      is_free_checkout: false,
      has_unavailable_items: false,
      has_already_owned_items: false,
      grouped_by_seller: [],
    }
    mockFulfillResult = { success: true }
  })

  it('rejects order creation when the cart is empty', async () => {
    const res = await createMarketplaceOrder({ buyerId: 'user-buyer-1' })
    expect(res.success).toBe(false)
    expect(res.error).toContain('Cannot checkout an empty shopping cart')
  })

  it('rejects order creation if any item in cart is unavailable', async () => {
    mockCartData = {
      items: [{ listing_id: 'l-1', course_id: 101, price: 50, currency: 'USD' }],
      has_unavailable_items: true,
      has_already_owned_items: false,
    }

    const res = await createMarketplaceOrder({ buyerId: 'user-buyer-1' })
    expect(res.success).toBe(false)
    expect(res.error).toContain('UNAVAILABLE_ITEMS_DETECTED')
  })

  it('creates an awaiting_payment order with precise integer minor units for paid courses', async () => {
    mockCartData = {
      items: [
        {
          id: 'cart-1',
          listing_id: 'list-101',
          course_id: 101,
          seller_tenant_id: 'tenant-a',
          price: 49.99,
          currency: 'USD',
          listing: {
            price_cents: 4999,
            currency: 'USD',
            author_id: 'instructor-1',
          },
        },
      ],
      item_count: 1,
      total_amount: 49.99,
      currency: 'USD',
      is_free_checkout: false,
      has_unavailable_items: false,
      has_already_owned_items: false,
    }

    const res = await createMarketplaceOrder({ buyerId: 'user-buyer-1' })

    expect(res.success).toBe(true)
    expect(res.order).toBeDefined()
    expect(res.order?.status).toBe('awaiting_payment')
    expect(res.order?.total_amount).toBe(49.99)
    expect(res.order?.total_minor_units).toBe(4999)
    expect(res.order?.is_free).toBe(false)
    expect(res.order?.order_number).toMatch(/^ORD-\d{8}-[A-Z0-9]+$/)
    expect(res.isAlreadyCompleted).toBe(false)
  })

  it('automatically completes and fulfills zero-cost orders ($0.00)', async () => {
    mockCartData = {
      items: [
        {
          id: 'cart-free',
          listing_id: 'list-free',
          course_id: 202,
          seller_tenant_id: 'tenant-b',
          price: 0,
          currency: 'USD',
          listing: {
            price_cents: 0,
            currency: 'USD',
            author_id: 'instructor-free',
          },
        },
      ],
      item_count: 1,
      total_amount: 0,
      currency: 'USD',
      is_free_checkout: true,
      has_unavailable_items: false,
      has_already_owned_items: false,
    }

    const res = await createMarketplaceOrder({ buyerId: 'user-buyer-1' })

    expect(res.success).toBe(true)
    expect(res.order?.is_free).toBe(true)
    expect(res.isAlreadyCompleted).toBe(true)
  })

  it('handles duplicate checkout submission idempotently using idempotencyKey', async () => {
    mockOrders.push({
      id: 'order-existing-99',
      order_number: 'ORD-20261122-EXIST',
      buyer_id: 'user-buyer-1',
      idempotency_key: 'idemp-xyz-123',
      status: 'awaiting_payment',
      total_amount: 49.99,
      currency: 'USD',
    })

    const res = await createMarketplaceOrder({
      buyerId: 'user-buyer-1',
      idempotencyKey: 'idemp-xyz-123',
    })

    expect(res.success).toBe(true)
    expect(res.order?.id).toBe('order-existing-99')
    // No new orders should be inserted
    expect(mockOrders).toHaveLength(1)
  })
})
