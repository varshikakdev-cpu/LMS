/**
 * Marketplace Rating Aggregation Tests
 * Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
 *
 * Verifies server-authoritative aggregate arithmetic, 1-to-5 star distribution,
 * dynamic updates when reviews are added/edited/removed, and honest "New" states.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  getCourseRatingSummary,
  recalculateCourseRatingAggregates,
} from '@/lib/marketplace/review-service'

// Mock state
let mockPublishedReviews: any[] = []
let mockStoredAggregate: any = null
let mockListingUpdated: any = null

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const queryChain: any = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
      }

      if (table === 'course_rating_aggregates') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockStoredAggregate, error: null }
        })
        queryChain.upsert = vi.fn().mockImplementation((payload: any) => {
          mockStoredAggregate = { ...payload }
          return { data: mockStoredAggregate, error: null }
        })
        return queryChain
      }

      if (table === 'reviews') {
        queryChain.select = vi.fn().mockImplementation(() => ({
          eq: vi.fn().mockImplementation(() => ({
            eq: vi.fn().mockImplementation(() => ({
              eq: vi.fn().mockImplementation(() => ({
                then: (resolve: any) => resolve({ data: mockPublishedReviews, error: null }),
              })),
            })),
          })),
        }))
        return queryChain
      }

      if (table === 'marketplace_listings') {
        queryChain.update = vi.fn().mockImplementation((payload: any) => {
          mockListingUpdated = payload
          return {
            eq: vi.fn().mockReturnValue({ data: null, error: null }),
          }
        })
        return queryChain
      }

      return queryChain
    },
  }),
}))

describe('Marketplace Server-Authoritative Rating Aggregations', () => {
  beforeEach(() => {
    mockPublishedReviews = []
    mockStoredAggregate = null
    mockListingUpdated = null
  })

  it('Scenario 15: returns null / honest empty state when course has zero published reviews', async () => {
    mockStoredAggregate = null

    const summary = await getCourseRatingSummary(101)
    expect(summary).toBeNull()
  })

  it('Scenario 9: calculates exact average, total count, and distribution across 1 to 5 stars', async () => {
    // 5 reviews: 5, 5, 4, 3, 1 -> sum = 18, avg = 18 / 5 = 3.60
    mockPublishedReviews = [
      { rating: 5 },
      { rating: 5 },
      { rating: 4 },
      { rating: 3 },
      { rating: 1 },
    ]

    await recalculateCourseRatingAggregates(101)

    expect(mockStoredAggregate).not.toBeNull()
    expect(mockStoredAggregate.total_reviews).toBe(5)
    expect(mockStoredAggregate.average_rating).toBe(3.6)
    expect(mockStoredAggregate.star_5_count).toBe(2)
    expect(mockStoredAggregate.star_4_count).toBe(1)
    expect(mockStoredAggregate.star_3_count).toBe(1)
    expect(mockStoredAggregate.star_2_count).toBe(0)
    expect(mockStoredAggregate.star_1_count).toBe(1)

    // Verify marketplace listing was updated
    expect(mockListingUpdated).toEqual({
      rating_avg: 3.6,
      rating_count: 5,
    })
  })

  it('Scenario 10: updates rating aggregates authoritatively when an existing review is edited', async () => {
    // Student edited 1-star review to 5-star -> ratings now [5, 5, 5, 4, 3] -> sum = 22, avg = 4.40
    mockPublishedReviews = [
      { rating: 5 },
      { rating: 5 },
      { rating: 5 },
      { rating: 4 },
      { rating: 3 },
    ]

    await recalculateCourseRatingAggregates(101)

    expect(mockStoredAggregate.total_reviews).toBe(5)
    expect(mockStoredAggregate.average_rating).toBe(4.4)
    expect(mockStoredAggregate.star_5_count).toBe(3)
    expect(mockStoredAggregate.star_1_count).toBe(0)
    expect(mockListingUpdated.rating_avg).toBe(4.4)
  })

  it('Scenario 11: recalculates rating aggregates and excludes reviews when a review is hidden or removed', async () => {
    // A fraudulent 5-star review was removed, leaving [5, 4, 3] -> sum = 12, avg = 4.00
    mockPublishedReviews = [
      { rating: 5 },
      { rating: 4 },
      { rating: 3 },
    ]

    await recalculateCourseRatingAggregates(101)

    expect(mockStoredAggregate.total_reviews).toBe(3)
    expect(mockStoredAggregate.average_rating).toBe(4.0)
    expect(mockListingUpdated.rating_count).toBe(3)
    expect(mockListingUpdated.rating_avg).toBe(4.0)
  })

  it('Scenario 9: provides accurate percentage distributions for client progress bars', async () => {
    mockStoredAggregate = {
      course_id: 101,
      total_reviews: 10,
      average_rating: 4.5,
      star_5_count: 6, // 60%
      star_4_count: 3, // 30%
      star_3_count: 1, // 10%
      star_2_count: 0, // 0%
      star_1_count: 0, // 0%
    }

    const summary = await getCourseRatingSummary(101)
    expect(summary).not.toBeNull()
    expect(summary?.distribution_percentages[5]).toBe(60)
    expect(summary?.distribution_percentages[4]).toBe(30)
    expect(summary?.distribution_percentages[3]).toBe(10)
    expect(summary?.distribution_percentages[2]).toBe(0)
    expect(summary?.distribution_percentages[1]).toBe(0)
  })
})
