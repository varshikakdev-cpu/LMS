/**
 * Marketplace Review Moderation & Anti-Censorship Trust Tests
 * Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
 *
 * Verifies audited platform moderation, preservation of genuine negative reviews,
 * prohibition of rating-based censorship, and RBAC permissions.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { moderateReview } from '@/lib/marketplace/review-moderation-service'

// State
let mockTargetReview: any = null
let mockModeratorUserRole: string | null = null
let mockAuditLogs: any[] = []

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const queryChain: any = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        update: vi.fn(),
        insert: vi.fn(),
        maybeSingle: vi.fn(),
      }

      if (table === 'tenant_users') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          const isAuthorized = ['super_admin', 'platform_moderator', 'admin'].includes(mockModeratorUserRole || '')
          return isAuthorized
            ? { data: { role: mockModeratorUserRole }, error: null }
            : { data: null, error: null }
        })
        return queryChain
      }

      if (table === 'reviews') {
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          return { data: mockTargetReview, error: null }
        })
        queryChain.update = vi.fn().mockImplementation((payload: any) => {
          if (mockTargetReview) {
            Object.assign(mockTargetReview, payload)
          }
          return {
            or: vi.fn().mockReturnValue({ data: null, error: null }),
          }
        })
        queryChain.select = vi.fn().mockImplementation(() => ({
          or: vi.fn().mockImplementation(() => ({
            maybeSingle: () => ({ data: mockTargetReview, error: null }),
          })),
          eq: vi.fn().mockImplementation(() => ({
            eq: vi.fn().mockImplementation(() => ({
              eq: vi.fn().mockImplementation(() => ({
                then: (resolve: any) => resolve({ data: [], error: null }),
              })),
            })),
          })),
        }))
        return queryChain
      }

      if (table === 'review_moderation_logs') {
        queryChain.insert = vi.fn().mockImplementation((payload: any) => {
          mockAuditLogs.push(payload)
          return { data: payload, error: null }
        })
        return queryChain
      }

      if (table === 'review_abuse_reports') {
        queryChain.update = vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({ data: null, error: null }),
          }),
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

describe('Marketplace Review Moderation & Negative Review Preservation', () => {
  beforeEach(() => {
    mockTargetReview = {
      id: 501,
      entity_id: 101,
      rating: 1,
      review_text: 'The exercises had no solution keys and the explanations were difficult to follow.',
      status: 'published',
    }
    mockModeratorUserRole = 'super_admin'
    mockAuditLogs = []
  })

  it('Scenario 8: rejects review moderation by non-moderators / regular students', async () => {
    mockModeratorUserRole = 'student' // Normal student tries to hide a review

    const res = await moderateReview({
      reviewId: 501,
      moderatorId: 'student-user-1',
      action: 'hide',
      reason: 'I do not like this review.',
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain('Unauthorized: Only platform administrators or moderators')
  })

  it('Scenario 12: strictly blocks hiding or removing negative reviews solely because of low rating or negative sentiment', async () => {
    // Attempting to hide a 1-star review citing "low rating" or "hurts conversion"
    const reasons = [
      'This is a negative review that hurts course enrollment.',
      'Low rating is unfair to instructor.',
      'Bad score reduces course ranking.',
      '1 star feedback is too critical.',
    ]

    for (const reason of reasons) {
      const res = await moderateReview({
        reviewId: 501,
        moderatorId: 'admin-mod-1',
        action: 'hide',
        reason,
      })

      expect(res.success).toBe(false)
      expect(res.error).toContain('Anti-censorship policy violation')
    }

    // Ensure status remained 'published'
    expect(mockTargetReview.status).toBe('published')
  })

  it('allows hiding or removing reviews that cite documented policy violations (spam, harassment, hate speech)', async () => {
    mockTargetReview.review_text = 'Check out this free crypto link: http://spam.xyz buy tokens now!'

    const res = await moderateReview({
      reviewId: 501,
      moderatorId: 'admin-mod-1',
      action: 'remove',
      reason: 'Confirmed commercial spam with external crypto solicitation link.',
    })

    expect(res.success).toBe(true)
    expect(res.newStatus).toBe('removed')
    expect(mockTargetReview.status).toBe('removed')

    // Verify audit log
    expect(mockAuditLogs.length).toBe(1)
    expect(mockAuditLogs[0].action).toBe('remove')
    expect(mockAuditLogs[0].moderator_id).toBe('admin-mod-1')
  })

  it('allows restoring or reinstating a falsely flagged review', async () => {
    mockTargetReview.status = 'hidden'

    const res = await moderateReview({
      reviewId: 501,
      moderatorId: 'admin-mod-1',
      action: 'restore',
      reason: 'Review inspected by human moderator and determined to be legitimate student critique.',
    })

    expect(res.success).toBe(true)
    expect(res.newStatus).toBe('published')
    expect(mockTargetReview.status).toBe('published')
    expect(mockAuditLogs[0].action).toBe('restore')
  })
})
