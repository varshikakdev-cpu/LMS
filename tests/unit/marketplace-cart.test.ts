/**
 * Marketplace Shopping Cart Tests
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Verifies persistent cart management, multi-tenant course aggregation,
 * duplicate prevention, already-owned course detection, and unapproved listing rejection.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getCart, addToCart, removeFromCart } from '@/lib/marketplace/cart-service'

// Mock Supabase admin client
const mockCartRows: any[] = []
const mockListings: any[] = []
const mockCourses: any[] = []
const mockTenants: any[] = []
const mockEntitlements: any[] = []

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'marketplace_cart_items') {
        const queryChain: any = {
          select: vi.fn().mockImplementation(() => queryChain),
          eq: vi.fn().mockImplementation((col: string, val: any) => {
            if (col === 'user_id') {
              const filtered = mockCartRows.filter((r) => r.user_id === val)
              queryChain.data = filtered
            }
            if (col === 'id') {
              queryChain.targetId = val
            }
            return queryChain
          }),
          order: vi.fn().mockImplementation(() => {
            return { data: queryChain.data || mockCartRows, error: null }
          }),
          insert: vi.fn().mockImplementation((payload: any) => {
            // Check unique violation (user_id, listing_id)
            const exists = mockCartRows.some(
              (r) => r.user_id === payload.user_id && r.listing_id === payload.listing_id
            )
            if (exists) {
              return {
                select: () => ({
                  single: () => ({ data: null, error: { code: '23505', message: 'duplicate key' } }),
                }),
              }
            }
            const newRow = { id: `cart-item-${Date.now()}`, ...payload }
            mockCartRows.push(newRow)
            return {
              select: () => ({
                single: () => ({ data: newRow, error: null }),
              }),
            }
          }),
          delete: vi.fn().mockImplementation(() => {
            const deleteChain: any = {
              eq: vi.fn().mockImplementation((col: string, val: any) => {
                if (col === 'id') {
                  const idx = mockCartRows.findIndex((r) => r.id === val)
                  if (idx >= 0) mockCartRows.splice(idx, 1)
                }
                if (col === 'user_id') {
                  // If second eq is user_id, ensure delete filtered
                }
                return deleteChain
              }),
            }
            return deleteChain
          }),
        }
        return queryChain
      }

      if (table === 'marketplace_listings') {
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockImplementation((col: string, vals: any[]) => ({
              data: mockListings.filter((l) => vals.includes(l.listing_id)),
              error: null,
            })),
            eq: vi.fn().mockImplementation((col: string, val: any) => ({
              single: () => ({
                data: mockListings.find((l) => l.listing_id === val) || null,
                error: null,
              }),
            })),
          }),
        }
      }

      if (table === 'courses') {
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockImplementation((col: string, vals: any[]) => ({
              data: mockCourses.filter((c) => vals.includes(c.course_id)),
              error: null,
            })),
            eq: vi.fn().mockImplementation((col: string, val: any) => ({
              single: () => ({
                data: mockCourses.find((c) => c.course_id === val) || null,
                error: null,
              }),
            })),
          }),
        }
      }

      if (table === 'tenants') {
        const res = {
          data: mockTenants,
          error: null,
          limit: vi.fn().mockImplementation(() => res),
        }
        return {
          select: vi.fn().mockReturnValue(res),
        }
      }

      if (table === 'entitlements') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col: string, val: any) => ({
              in: vi.fn().mockImplementation(() => ({
                eq: vi.fn().mockImplementation(() => {
                  const res = {
                    data: mockEntitlements.filter((e) => e.user_id === val),
                    error: null,
                    limit: vi.fn().mockImplementation(() => res),
                  }
                  return res
                }),
              })),
              eq: vi.fn().mockImplementation((col2: string, val2: any) => ({
                eq: vi.fn().mockImplementation(() => ({
                  maybeSingle: () => ({
                    data: mockEntitlements.find((e) => e.user_id === val && e.course_id === val2) || null,
                    error: null,
                  }),
                })),
              })),
            })),
          }),
        }
      }

      return { select: vi.fn().mockReturnThis() }
    },
  }),
}))

describe('Marketplace Shopping Cart & Multi-Tenant Aggregation', () => {
  beforeEach(() => {
    mockCartRows.length = 0
    mockListings.length = 0
    mockCourses.length = 0
    mockTenants.length = 0
    mockEntitlements.length = 0

    // Seed mock tenants
    mockTenants.push(
      { id: 'tenant-a', name: 'MIT Open Courseware', slug: 'mit' },
      { id: 'tenant-b', name: 'Stanford Online', slug: 'stanford' }
    )

    // Seed courses
    mockCourses.push(
      { course_id: 101, title: 'Distributed Systems', slug: 'dist-sys', status: 'published', deleted_at: null },
      { course_id: 102, title: 'Machine Learning', slug: 'ml-101', status: 'published', deleted_at: null },
      { course_id: 103, title: 'Draft Course', slug: 'draft-course', status: 'draft', deleted_at: null }
    )

    // Seed listings
    mockListings.push(
      {
        listing_id: 'list-101',
        course_id: 101,
        tenant_id: 'tenant-a',
        status: 'approved',
        is_published: true,
        price_cents: 4900,
        currency: 'USD',
      },
      {
        listing_id: 'list-102',
        course_id: 102,
        tenant_id: 'tenant-b',
        status: 'approved',
        is_published: true,
        price_cents: 0, // Free course
        currency: 'USD',
      },
      {
        listing_id: 'list-103',
        course_id: 103,
        tenant_id: 'tenant-a',
        status: 'under_review', // Unapproved
        is_published: false,
        price_cents: 2900,
        currency: 'USD',
      }
    )
  })

  it('adds an approved marketplace course to the user cart', async () => {
    const result = await addToCart('user-buyer-1', 'list-101')
    expect(result.success).toBe(true)
    expect(result.cartItem).toBeDefined()
    expect(result.cartItem?.listing_id).toBe('list-101')
    expect(result.cartItem?.price).toBe(49)
  })

  it('rejects adding an unapproved marketplace listing', async () => {
    const result = await addToCart('user-buyer-1', 'list-103')
    expect(result.success).toBe(false)
    expect(result.error).toContain('not available for purchase')
  })

  it('prevents duplicate line items in the cart', async () => {
    await addToCart('user-buyer-1', 'list-101')
    const duplicateResult = await addToCart('user-buyer-1', 'list-101')
    expect(duplicateResult.success).toBe(false)
    expect(duplicateResult.error).toContain('DUPLICATE_ITEM')
  })

  it('rejects adding a course the user already owns', async () => {
    mockEntitlements.push({
      user_id: 'user-buyer-1',
      course_id: 101,
      status: 'active',
      expires_at: null,
    })

    const result = await addToCart('user-buyer-1', 'list-101')
    expect(result.success).toBe(false)
    expect(result.error).toContain('ALREADY_OWNED')
  })

  it('computes accurate cart totals and groups items by seller tenant', async () => {
    // Add courses from two different institutions
    mockCartRows.push(
      { id: 'item-1', user_id: 'user-buyer-1', listing_id: 'list-101', course_id: 101, seller_tenant_id: 'tenant-a', added_at: new Date().toISOString() },
      { id: 'item-2', user_id: 'user-buyer-1', listing_id: 'list-102', course_id: 102, seller_tenant_id: 'tenant-b', added_at: new Date().toISOString() }
    )

    const cart = await getCart('user-buyer-1')

    expect(cart.item_count).toBe(2)
    expect(cart.total_amount).toBe(49.00)
    expect(cart.has_unavailable_items).toBe(false)
    expect(cart.has_already_owned_items).toBe(false)

    // Verify grouping by seller
    expect(cart.grouped_by_seller).toHaveLength(2)
    const mitGroup = cart.grouped_by_seller.find((g) => g.seller_tenant_id === 'tenant-a')
    const stanfordGroup = cart.grouped_by_seller.find((g) => g.seller_tenant_id === 'tenant-b')

    expect(mitGroup?.subtotal).toBe(49.00)
    expect(stanfordGroup?.subtotal).toBe(0.00)
  })

  it('detects when an item in cart becomes unavailable or suspended', async () => {
    mockCartRows.push({
      id: 'item-1',
      user_id: 'user-buyer-1',
      listing_id: 'list-101',
      course_id: 101,
      seller_tenant_id: 'tenant-a',
      added_at: new Date().toISOString(),
    })

    // Listing suspended by super-admin
    mockListings[0].status = 'suspended'
    mockListings[0].is_published = false

    const cart = await getCart('user-buyer-1')
    expect(cart.has_unavailable_items).toBe(true)
    expect(cart.items[0].is_available).toBe(false)
  })

  it('allows removing an item from the cart', async () => {
    mockCartRows.push({
      id: 'item-1',
      user_id: 'user-buyer-1',
      listing_id: 'list-101',
      course_id: 101,
      seller_tenant_id: 'tenant-a',
      added_at: new Date().toISOString(),
    })

    const res = await removeFromCart('user-buyer-1', 'item-1')
    expect(res.success).toBe(true)
    expect(mockCartRows).toHaveLength(0)
  })
})
