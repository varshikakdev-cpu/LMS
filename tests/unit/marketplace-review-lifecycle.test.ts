/**
 * Marketplace Review Lifecycle, Editing & Abuse Reporting Tests
 * Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
 *
 * Verifies one-review-per-learner uniqueness, controlled self-editing,
 * edit history audit trails, and abuse reporting protections.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  submitCourseReview,
  updateCourseReview,
  reportCourseReview,
} from '@/lib/marketplace/review-service'

// State
let mockReviewsTable: any[] = []
let mockEditHistoryTable: any[] = []
let mockAbuseReportsTable: any[] = []

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const queryChain: any = {
        select: vi.fn().mockReturnThis(),
        insert: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
        eq: vi.fn().mockReturnThis(),
        neq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        single: vi.fn(),
        maybeSingle: vi.fn(),
      }

      if (table === 'courses') {
        queryChain.single = vi.fn().mockReturnValue({
          data: { id: 101, author_id: 'instructor-9', tenant_id: 'tenant-1' },
          error: null,
        })
        return queryChain
      }

      if (table === 'tenant_users') {
        queryChain.maybeSingle = vi.fn().mockReturnValue({ data: null, error: null })
        return queryChain
      }

      if (table === 'enrollments' || table === 'entitlements') {
        queryChain.maybeSingle = vi.fn().mockReturnValue({
          data: { id: 1, status: 'active' },
          error: null,
        })
        return queryChain
      }

      if (table === 'marketplace_order_items') {
        queryChain.maybeSingle = vi.fn().mockReturnValue({ data: null, error: null })
        return queryChain
      }

      if (table === 'reviews') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockReviewsTable[0] || null, error: null }
        })

        queryChain.insert = vi.fn().mockImplementation((payload: any) => {
          const row = { id: 201, ...payload }
          mockReviewsTable.push(row)
          return {
            select: vi.fn().mockReturnValue({
              single: () => ({ data: row, error: null }),
            }),
          }
        })

        queryChain.update = vi.fn().mockImplementation((payload: any) => {
          if (mockReviewsTable[0]) {
            Object.assign(mockReviewsTable[0], payload)
          }
          return {
            or: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: () => ({ data: mockReviewsTable[0], error: null }),
              }),
            }),
          }
        })

        queryChain.select = vi.fn().mockImplementation(() => {
          return {
            or: vi.fn().mockImplementation(() => ({
              maybeSingle: () => ({ data: mockReviewsTable[0] || null, error: null }),
            })),
            eq: vi.fn().mockImplementation(() => ({
              eq: vi.fn().mockImplementation(() => ({
                eq: vi.fn().mockImplementation(() => ({
                  maybeSingle: () => ({ data: mockReviewsTable[0] || null, error: null }),
                  then: (resolve: any) => resolve({ data: mockReviewsTable, error: null }),
                })),
                then: (resolve: any) => resolve({ data: mockReviewsTable, error: null }),
              })),
            })),
            then: (resolve: any) => resolve({ data: mockReviewsTable, error: null }),
          }
        })

        return queryChain
      }

      if (table === 'review_edit_history') {
        queryChain.insert = vi.fn().mockImplementation((payload: any) => {
          mockEditHistoryTable.push(payload)
          return { data: payload, error: null }
        })
        return queryChain
      }

      if (table === 'review_abuse_reports') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockAbuseReportsTable[0] || null, error: null }
        })
        queryChain.insert = vi.fn().mockImplementation((payload: any) => {
          mockAbuseReportsTable.push(payload)
          return { error: null }
        })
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

describe('Marketplace Review Lifecycle, Controlled Editing & Abuse Reports', () => {
  beforeEach(() => {
    mockReviewsTable = []
    mockEditHistoryTable = []
    mockAbuseReportsTable = []
  })

  it('Scenario 1: allows eligible learner to post initial review with star rating and feedback', async () => {
    const res = await submitCourseReview({
      courseId: 101,
      userId: 'student-user-1',
      rating: 5,
      reviewText: 'Outstanding distributed systems course with rigorous exercises!',
    })

    expect(res.success).toBe(true)
    expect(res.review?.rating).toBe(5)
    expect(res.review?.is_verified_enrollment).toBe(true)
    expect(res.review?.status).toBe('published')
  })

  it('Scenario 3: prevents duplicate reviews from the same learner for the same course', async () => {
    // Existing review in DB
    mockReviewsTable = [
      {
        id: 201,
        entity_id: 101,
        user_id: 'student-user-1',
        rating: 4,
        review_text: 'Good course',
        status: 'published',
        is_verified_enrollment: true,
      },
    ]

    const res = await submitCourseReview({
      courseId: 101,
      userId: 'student-user-1',
      rating: 5,
      reviewText: 'Trying to post a second review',
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain('You have already reviewed this course')
  })

  it('Scenario 4: allows eligible learner to edit their existing review and logs edit history', async () => {
    mockReviewsTable = [
      {
        id: 201,
        entity_id: 101,
        user_id: 'student-user-1',
        rating: 4,
        review_text: 'Initial review text here.',
        status: 'published',
      },
    ]

    const res = await updateCourseReview({
      reviewId: 201,
      userId: 'student-user-1',
      rating: 5,
      reviewText: 'Updated review: finished final project, absolutely 5 stars!',
    })

    expect(res.success).toBe(true)
    expect(res.review?.rating).toBe(5)
    expect(res.review?.review_text).toContain('Updated review')

    // Verify edit history was recorded
    expect(mockEditHistoryTable.length).toBe(1)
    expect(mockEditHistoryTable[0].previous_rating).toBe(4)
    expect(mockEditHistoryTable[0].new_rating).toBe(5)
  })

  it('Scenario 5: prevents student from updating another student’s review', async () => {
    mockReviewsTable = [
      {
        id: 201,
        entity_id: 101,
        user_id: 'student-user-1', // Belongs to student 1
        rating: 4,
        review_text: 'Original text.',
        status: 'published',
      },
    ]

    // Student 2 tries to edit Student 1's review
    const res = await updateCourseReview({
      reviewId: 201,
      userId: 'malicious-student-2',
      rating: 1,
      reviewText: 'Hacked your review!',
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain('Unauthorized: You can only edit your own reviews')
  })

  it('Scenario 8: prevents editing a review that has been removed by platform moderation', async () => {
    mockReviewsTable = [
      {
        id: 201,
        entity_id: 101,
        user_id: 'student-user-1',
        rating: 1,
        review_text: 'Spam text',
        status: 'removed', // Removed by moderator
      },
    ]

    const res = await updateCourseReview({
      reviewId: 201,
      userId: 'student-user-1',
      rating: 5,
      reviewText: 'Trying to resurrect removed review',
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain('Cannot edit a review that was removed by moderation')
  })

  it('allows students to report inappropriate reviews and prevents self-reporting', async () => {
    mockReviewsTable = [
      {
        id: 201,
        entity_id: 101,
        user_id: 'student-user-1',
        reported_count: 0,
        status: 'published',
      },
    ]

    // Self-reporting attempt
    const selfReport = await reportCourseReview({
      reviewId: 201,
      reporterId: 'student-user-1',
      reason: 'spam',
    })
    expect(selfReport.success).toBe(false)
    expect(selfReport.error).toContain('cannot report your own review')

    // Legitimate peer report
    const peerReport = await reportCourseReview({
      reviewId: 201,
      reporterId: 'concerned-student-2',
      reason: 'spam',
      details: 'This review contains an external scam URL.',
    })
    expect(peerReport.success).toBe(true)
    expect(mockAbuseReportsTable.length).toBe(1)
    expect(mockAbuseReportsTable[0].reason).toBe('spam')
  })
})
