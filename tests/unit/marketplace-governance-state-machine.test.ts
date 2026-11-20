import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  moderateMarketplaceListing,
  claimMarketplaceReview,
  withdrawMarketplaceListing,
} from '@/lib/marketplace/listing-management'
import type { MarketplaceListing } from '@/lib/marketplace/types'

// Mock isSuperAdmin
let mockIsSuper = true
vi.mock('@/lib/supabase/get-user-role', () => ({
  isSuperAdmin: vi.fn(() => Promise.resolve(mockIsSuper)),
}))

// Mock Supabase
let mockListing: MarketplaceListing | null = null
let mockUpdatePayload: Record<string, unknown> | null = null
let mockAuditLogPayload: Record<string, unknown> | null = null

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === 'marketplace_listings') {
        const query: Record<string, unknown> = {}
        query.select = vi.fn().mockReturnValue(query)
        query.eq = vi.fn().mockReturnValue(query)
        query.single = vi.fn().mockImplementation(() =>
          Promise.resolve({ data: mockListing, error: mockListing ? null : { message: 'Not found' } })
        )
        query.maybeSingle = vi.fn().mockImplementation(() =>
          Promise.resolve({ data: mockListing, error: null })
        )
        query.update = vi.fn((payload: Record<string, unknown>) => {
          mockUpdatePayload = payload
          return query
        })
        query.then = (resolve: (val: unknown) => void) => resolve({ data: mockListing, error: null })
        return query
      }
      if (table === 'courses') {
        return {
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation(() => Promise.resolve({ error: null })),
          }),
        }
      }
      if (table === 'marketplace_review_snapshots') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: { revision_number: 1 } }),
                }),
              }),
            }),
          }),
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { snapshot_id: 'snap-1', revision_number: 2, decision: 'approved' },
                error: null,
              }),
            }),
          }),
        }
      }
      if (table === 'marketplace_moderation_audit_log') {
        return {
          insert: vi.fn((payload: Record<string, unknown>) => {
            mockAuditLogPayload = payload
            return Promise.resolve({ error: null })
          }),
        }
      }
      if (table === 'course_modules' || table === 'lessons') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                order: vi.fn().mockResolvedValue({ data: [] }),
              }),
              order: vi.fn().mockResolvedValue({ data: [] }),
            }),
          }),
        }
      }
      if (table === 'notifications' || table === 'user_notifications') {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: { id: 101 }, error: null }),
            }),
          }),
        }
      }
      return {}
    }),
  })),
}))

describe('Marketplace Governance — State Machine & Moderation Lifecycle', () => {
  beforeEach(() => {
    mockIsSuper = true
    mockUpdatePayload = null
    mockAuditLogPayload = null
    mockListing = {
      listing_id: 'list-101',
      course_id: 201,
      tenant_id: 'tenant-alpha',
      author_id: 'user-instructor-1',
      slug: 'intro-to-algorithms',
      title: 'Introduction to Algorithms',
      description: 'Comprehensive course on algorithms.',
      short_description: 'Algorithms and complexity.',
      thumbnail_url: 'https://example.com/thumb.jpg',
      trailer_url: null,
      level: 'intermediate',
      estimated_duration_minutes: 240,
      language: 'en',
      category_id: 1,
      category_name: 'Computer Science',
      tags: ['algorithms'],
      learning_objectives: ['Master Big-O', 'Implement Binary Trees'],
      publisher_name: 'Alpha University',
      publisher_logo_url: null,
      publisher_slug: 'alpha-uni',
      author_name: 'Prof. Donald Knuth',
      author_avatar_url: null,
      status: 'submitted',
      is_published: false,
      price_cents: 0,
      currency: 'USD',
      is_free: true,
      featured: false,
      rating_avg: null,
      rating_count: 0,
      published_lesson_count: 10,
      preview_lesson_count: 2,
      version: 1,
      submitted_version: 1,
      approved_version: null,
      moderator_notes: null,
      quality_score: 0.95,
      last_moderated_by: null,
      last_moderated_at: null,
      approved_snapshot: null,
      submitted_at: '2026-11-20T10:00:00Z',
      reviewed_at: null,
      reviewed_by: null,
      rejection_reason: null,
      created_at: '2026-11-20T10:00:00Z',
      updated_at: '2026-11-20T10:00:00Z',
    }
  })

  it('allows super-admin to claim a submitted review transitioning status to under_review', async () => {
    const result = await claimMarketplaceReview('list-101', 'super-admin-99')

    expect(result.success).toBe(true)
    expect(mockUpdatePayload?.status).toBe('under_review')
    expect(mockUpdatePayload?.last_moderated_by).toBe('super-admin-99')
    expect(mockUpdatePayload?.version).toBe(2)
  })

  it('allows super-admin to approve an eligible listing with optimistic concurrency', async () => {
    mockListing!.status = 'under_review'
    mockListing!.version = 2

    const result = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'approve',
      superAdminId: 'super-admin-99',
      notes: 'Approved after verifying curriculum and previews.',
      expectedVersion: 2,
    })

    expect(result.success).toBe(true)
    expect(mockUpdatePayload?.status).toBe('approved')
    expect(mockUpdatePayload?.is_published).toBe(true)
    expect(mockUpdatePayload?.version).toBe(3)
    expect(mockAuditLogPayload?.action).toBe('moderate_approve')
  })

  it('detects optimistic concurrency conflicts and rejects stale operations', async () => {
    mockListing!.version = 3 // Listing has moved to v3

    const result = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'approve',
      superAdminId: 'super-admin-99',
      expectedVersion: 2, // Caller expected v2
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('STALE_REVISION_ERROR')
  })

  it('enforces separation of duties: prevents author from approving own course without audit override', async () => {
    mockListing!.author_id = 'super-admin-99' // Super admin is the course author

    const result = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'approve',
      superAdminId: 'super-admin-99',
      allowSelfReview: false, // Override not granted
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('Separation of duties violation')
  })

  it('allows self-review when explicitly confirmed with audited justification', async () => {
    mockListing!.author_id = 'super-admin-99'

    const result = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'approve',
      superAdminId: 'super-admin-99',
      allowSelfReview: true,
      notes: 'Emergency approval for accredited course.',
    })

    expect(result.success).toBe(true)
    expect(mockUpdatePayload?.status).toBe('approved')
    expect(mockUpdatePayload?.moderator_notes).toContain('[SELF_REVIEW_AUTHORIZED]')
  })

  it('allows super-admin to request changes and requires feedback notes', async () => {
    const result = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'request_changes',
      superAdminId: 'super-admin-99',
      notes: 'Please add at least one more free preview lesson.',
    })

    expect(result.success).toBe(true)
    expect(mockUpdatePayload?.status).toBe('changes_requested')
    expect(mockUpdatePayload?.is_published).toBe(false)
  })

  it('blocks request_changes without notes', async () => {
    const result = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'request_changes',
      superAdminId: 'super-admin-99',
      notes: '   ', // Empty notes
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('Editorial notes are required')
  })

  it('allows super-admin to suspend and reinstate listings', async () => {
    mockListing!.status = 'approved'
    mockListing!.is_published = true

    // 1. Suspend
    const suspendRes = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'suspend',
      superAdminId: 'super-admin-99',
      notes: 'Temporarily suspended due to syllabus review.',
    })
    expect(suspendRes.success).toBe(true)
    expect(mockUpdatePayload?.status).toBe('suspended')
    expect(mockUpdatePayload?.is_published).toBe(false)

    // 2. Reinstate
    mockListing!.status = 'suspended'
    const reinstateRes = await moderateMarketplaceListing({
      listingId: 'list-101',
      action: 'reinstate',
      superAdminId: 'super-admin-99',
      notes: 'Audit passed, reinstated.',
    })
    expect(reinstateRes.success).toBe(true)
    expect(mockUpdatePayload?.status).toBe('approved')
    expect(mockUpdatePayload?.is_published).toBe(true)
  })

  it('allows instructor to withdraw listing from marketplace', async () => {
    const result = await withdrawMarketplaceListing(201, 'tenant-alpha', 'user-instructor-1')

    expect(result.success).toBe(true)
    expect(mockUpdatePayload?.status).toBe('withdrawn')
    expect(mockUpdatePayload?.is_published).toBe(false)
  })
})
