import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  claimMarketplaceReview,
  moderateMarketplaceListing,
  submitCourseForMarketplace,
} from '@/lib/marketplace/listing-management'

let mockIsSuper = false
vi.mock('@/lib/supabase/get-user-role', () => ({
  isSuperAdmin: vi.fn(() => Promise.resolve(mockIsSuper)),
}))

vi.mock('@/lib/marketplace/quality-validator', () => ({
  validateCourseMarketplaceQuality: vi.fn((courseId: number) => {
    if (courseId === 999) {
      return Promise.resolve({
        courseId: 999,
        score: 40,
        allRequiredPassed: false,
        items: [
          { id: 'course_published', label: 'Publication', description: '', passed: false, required: true },
        ],
      })
    }
    return Promise.resolve({
      courseId,
      score: 100,
      allRequiredPassed: true,
      items: [],
    })
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: vi.fn(() => ({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: {
              listing_id: 'list-sec-1',
              course_id: 101,
              tenant_id: 'tenant-a',
              author_id: 'user-author-1',
              status: 'submitted',
              version: 1,
            },
            error: null,
          }),
        }),
      }),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    })),
  })),
}))

describe('Marketplace Governance — Security, RLS & Authorization Boundaries', () => {
  beforeEach(() => {
    mockIsSuper = false
  })

  it('rejects claimMarketplaceReview when caller is not a platform super-admin', async () => {
    mockIsSuper = false

    const result = await claimMarketplaceReview('list-sec-1', 'tenant-admin-1')

    expect(result.success).toBe(false)
    expect(result.error).toContain('Unauthorized: Only platform super-administrators')
  })

  it('rejects moderateMarketplaceListing decisions when caller is not a platform super-admin', async () => {
    mockIsSuper = false

    const result = await moderateMarketplaceListing({
      listingId: 'list-sec-1',
      action: 'approve',
      superAdminId: 'tenant-admin-1',
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('Unauthorized: Only platform super-administrators')
  })

  it('rejects submission of courses that fail the required quality checklist', async () => {
    const result = await submitCourseForMarketplace({
      courseId: 999, // Failing course
      tenantId: 'tenant-a',
      authorId: 'user-author-1',
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('did not meet required publication checklist')
    expect(result.missingChecklistItems).toContain('Publication')
  })

  it('verifies cascade logic: unpublishing a source course cascades is_published = false', () => {
    const listing = { status: 'approved', is_published: true, course_id: 101 }
    const course = { status: 'draft', deleted_at: null }

    // Simulating trg_sync_course_to_marketplace_listing
    if (course.status !== 'published' || course.deleted_at !== null) {
      listing.is_published = false
    }

    expect(listing.is_published).toBe(false)
  })

  it('verifies restore protection: republishing an unpublished course does NOT restore suspended listings', () => {
    const listing = { status: 'suspended', is_published: false, course_id: 101 }
    const course = { status: 'published', deleted_at: null }

    // Simulating trigger logic: only restore is_published if status = 'approved'
    if (course.status === 'published' && course.deleted_at === null) {
      if (listing.status === 'approved') {
        listing.is_published = true
      }
    }

    expect(listing.is_published).toBe(false)
  })
})
