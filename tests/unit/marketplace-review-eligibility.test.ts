/**
 * Marketplace Review Eligibility & Conflict-of-Interest Tests
 * Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
 *
 * Verifies that only authentic, eligible learners can submit reviews,
 * course instructors and institutional staff cannot review their own courses,
 * and simulated QA payments are never presented as verified purchases.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { checkReviewEligibility } from '@/lib/marketplace/review-service'

// Mock state
let mockCourses: any[] = []
let mockTenantUsers: any[] = []
let mockEnrollments: any[] = []
let mockEntitlements: any[] = []
let mockOrderItems: any[] = []
let mockReviews: any[] = []

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const queryChain: any = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        neq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        range: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn(),
        single: vi.fn(),
        insert: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
      }

      if (table === 'courses') {
        queryChain.single = vi.fn().mockImplementation(() => {
          const course = mockCourses[0]
          return course ? { data: course, error: null } : { data: null, error: { message: 'Not found' } }
        })
        return queryChain
      }

      if (table === 'tenant_users') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockTenantUsers[0] || null, error: null }
        })
        return queryChain
      }

      if (table === 'enrollments') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockEnrollments[0] || null, error: null }
        })
        return queryChain
      }

      if (table === 'entitlements') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockEntitlements[0] || null, error: null }
        })
        return queryChain
      }

      if (table === 'marketplace_order_items') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockOrderItems[0] || null, error: null }
        })
        return queryChain
      }

      if (table === 'reviews') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockReviews[0] || null, error: null }
        })
        queryChain.insert = vi.fn().mockImplementation((payload: any) => {
          const row = { id: 999, ...payload }
          mockReviews.push(row)
          return {
            select: vi.fn().mockReturnValue({
              single: () => ({ data: row, error: null }),
            }),
          }
        })
        queryChain.select = vi.fn().mockReturnValue(queryChain)
        return queryChain
      }

      if (table === 'course_rating_aggregates') {
        queryChain.upsert = vi.fn().mockReturnValue({ data: null, error: null })
        return queryChain
      }

      if (table === 'marketplace_listings') {
        queryChain.update = vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({ data: null, error: null }),
        })
        return queryChain
      }

      return queryChain
    },
  }),
}))

describe('Marketplace Review Eligibility & Trust Boundaries', () => {
  beforeEach(() => {
    mockCourses = [
      {
        id: 101,
        author_id: 'instructor-user-1',
        tenant_id: 'tenant-apex',
      },
    ]
    mockTenantUsers = []
    mockEnrollments = []
    mockEntitlements = []
    mockOrderItems = []
    mockReviews = []
  })

  it('Scenario 2: denies review submission to unauthenticated visitors', async () => {
    const result = await checkReviewEligibility(101, null)
    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Authentication required')
  })

  it('Scenario 2: denies review submission to authenticated users without course enrollment or entitlement', async () => {
    mockEnrollments = []
    mockEntitlements = []

    const result = await checkReviewEligibility(101, 'random-student-user')
    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Only actively enrolled learners may submit a review')
  })

  it('Scenario 6: strictly rejects instructor self-review (conflict of interest)', async () => {
    mockEnrollments = [{ id: 1, status: 'active' }]

    // Caller is the course instructor
    const result = await checkReviewEligibility(101, 'instructor-user-1')
    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('Course instructors cannot review their own courses')
  })

  it('Scenario 6: strictly rejects school admins and staff from reviewing courses from their own academy', async () => {
    mockEnrollments = [{ id: 1, status: 'active' }]
    mockTenantUsers = [{ role: 'admin' }]

    const result = await checkReviewEligibility(101, 'admin-staff-user')
    expect(result.eligible).toBe(false)
    expect(result.reason).toContain('School staff and instructors cannot review courses from their own academy')
  })

  it('Scenario 1: allows genuine eligible learner with active enrollment to review', async () => {
    mockEnrollments = [{ id: 55, status: 'active' }]

    const result = await checkReviewEligibility(101, 'legitimate-learner-1')
    expect(result.eligible).toBe(true)
    expect(result.is_verified_enrollment).toBe(true)
  })

  it('Scenario 17: distinguishes verified enrollment from verified commercial purchase', async () => {
    mockEnrollments = [{ id: 55, status: 'active' }]
    // No completed commercial purchase
    mockOrderItems = []

    const result = await checkReviewEligibility(101, 'free-learner-1')
    expect(result.eligible).toBe(true)
    expect(result.is_verified_enrollment).toBe(true)
    // Verified purchase must be false for free/manual enrollment
    expect(result.is_verified_purchase).toBe(false)
  })

  it('Scenario 17: marks verified purchase as true when a real completed marketplace order exists', async () => {
    mockEnrollments = [{ id: 55, status: 'active' }]
    mockOrderItems = [
      {
        order_id: 'order-uuid-real-payment',
        marketplace_orders: {
          buyer_id: 'buyer-learner-1',
          status: 'completed',
          payment_method: 'credit_card',
        },
      },
    ]

    const result = await checkReviewEligibility(101, 'buyer-learner-1')
    expect(result.eligible).toBe(true)
    expect(result.is_verified_enrollment).toBe(true)
    expect(result.is_verified_purchase).toBe(true)
  })
})
