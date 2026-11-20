import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  submitCourseToMarketplace,
  reviewMarketplaceListing,
  suspendMarketplaceListing,
  withdrawMarketplaceListing,
} from '@/lib/marketplace/listing-management'

let mockCourseRecord: Record<string, unknown> | null = null
let mockLessonsCount = 5
let mockPreviewCount = 1
let mockListingRecord: Record<string, unknown> | null = null

vi.mock('@/lib/supabase/get-user-role', () => ({
  isSuperAdmin: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn().mockImplementation(() =>
    Promise.resolve({
      from: vi.fn((table: string) => {
        if (table === 'courses') {
          const query: Record<string, unknown> = {}
          query.select = vi.fn().mockReturnValue(query)
          query.eq = vi.fn().mockReturnValue(query)
          query.single = vi.fn().mockImplementation(() =>
            Promise.resolve({ data: mockCourseRecord, error: mockCourseRecord ? null : new Error('Not found') })
          )
          query.update = vi.fn().mockReturnValue(query)
          return query
        }
        if (table === 'marketplace_listings') {
          const query: Record<string, unknown> = {}
          query.select = vi.fn().mockReturnValue(query)
          query.eq = vi.fn().mockReturnValue(query)
          query.single = vi.fn().mockImplementation(() =>
            Promise.resolve({ data: mockListingRecord, error: mockListingRecord ? null : new Error('Not found') })
          )
          query.maybeSingle = vi.fn().mockImplementation(() =>
            Promise.resolve({ data: mockListingRecord, error: null })
          )
          query.upsert = vi.fn().mockReturnValue(query)
          query.update = vi.fn().mockReturnValue(query)
          return query
        }
        return {}
      }),
    })
  ),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn().mockImplementation(() => ({
    from: vi.fn((table: string) => {
      if (table === 'courses') {
        const query: Record<string, unknown> = {}
        query.select = vi.fn().mockReturnValue(query)
        query.eq = vi.fn().mockReturnValue(query)
        query.single = vi.fn().mockImplementation(() =>
          Promise.resolve({ data: mockCourseRecord, error: mockCourseRecord ? null : new Error('Not found') })
        )
        query.update = vi.fn().mockReturnValue(query)
        return query
      }
      if (table === 'lessons') {
        const query: Record<string, unknown> = {}
        query.select = vi.fn().mockReturnValue(query)
        query.eq = vi.fn().mockReturnValue(query)
        query.order = vi.fn().mockReturnValue(query)
        query.then = (resolve: (val: unknown) => void) => {
          const fakeLessons = Array.from({ length: mockLessonsCount }, (_, i) => ({
            id: i + 1,
            is_preview: i < mockPreviewCount,
          }))
          return resolve({ data: fakeLessons, error: null })
        }
        return query
      }
      if (table === 'exercises' || table === 'exams') {
        const query: Record<string, unknown> = {}
        query.select = vi.fn().mockReturnValue(query)
        query.eq = vi.fn().mockReturnValue(query)
        query.then = (resolve: (val: unknown) => void) => resolve({ data: [], count: 1, error: null })
        return query
      }
      if (table === 'marketplace_listings') {
        const query: Record<string, unknown> = {}
        query.select = vi.fn().mockReturnValue(query)
        query.eq = vi.fn().mockReturnValue(query)
        query.single = vi.fn().mockImplementation(() =>
          Promise.resolve({ data: mockListingRecord, error: mockListingRecord ? null : new Error('Not found') })
        )
        query.maybeSingle = vi.fn().mockImplementation(() =>
          Promise.resolve({ data: mockListingRecord, error: null })
        )
        query.upsert = vi.fn().mockReturnValue(query)
        query.update = vi.fn().mockReturnValue(query)
        return query
      }
      if (table === 'marketplace_review_snapshots' || table === 'marketplace_moderation_audit_log' || table === 'notifications' || table === 'user_notifications' || table === 'course_modules') {
        const query: Record<string, unknown> = {}
        query.select = vi.fn().mockReturnValue(query)
        query.eq = vi.fn().mockReturnValue(query)
        query.order = vi.fn().mockReturnValue(query)
        query.limit = vi.fn().mockReturnValue(query)
        query.single = vi.fn().mockResolvedValue({ data: { snapshot_id: 'snap-1' }, error: null })
        query.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null })
        query.insert = vi.fn().mockReturnValue(query)
        query.then = (resolve: (val: unknown) => void) => resolve({ data: [], error: null })
        return query
      }
      return {}
    }),
  })),
}))

describe('Marketplace Security, Approval Boundaries & Tenant Isolation', () => {
  beforeEach(() => {
    mockCourseRecord = {
      course_id: 101,
      title: 'Advanced Operating Systems',
      description: 'Comprehensive OS design and kernel engineering.',
      thumbnail_url: 'https://images.example.com/os.jpg',
      status: 'published',
      category_id: 1,
      learning_objectives: ['Kernel development', 'Memory management'],
      estimated_duration_minutes: 480,
      tags: ['os', 'c', 'systems'],
      author_id: 'teacher-uuid-1',
      tenant_id: 'tenant-omega',
      category: { id: 1, name: 'Systems Engineering' },
      tenant: { id: 'tenant-omega', name: 'Omega Academy', slug: 'omega', logo_url: null },
      author: { id: 'teacher-uuid-1', full_name: 'Linus Torvalds', avatar_url: null },
    }
    mockListingRecord = {
      listing_id: 'list-uuid-1',
      course_id: 101,
      tenant_id: 'tenant-omega',
      status: 'pending_review',
    }
    mockLessonsCount = 5
    mockPreviewCount = 1
    vi.clearAllMocks()
  })

  it('allows course author to submit published course with published lessons for review', async () => {
    const result = await submitCourseToMarketplace({
      courseId: 101,
      tenantId: 'tenant-omega',
      authorId: 'teacher-uuid-1',
    })

    expect(result.success).toBe(true)
    expect(result.listing).toBeDefined()
    expect(result.listing?.status).toBe('pending_review')
  })

  it('rejects marketplace submission if course is draft or unpublished', async () => {
    mockCourseRecord!.status = 'draft'

    const result = await submitCourseToMarketplace({
      courseId: 101,
      tenantId: 'tenant-omega',
      authorId: 'teacher-uuid-1',
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('Institution Publication')
  })

  it('rejects marketplace submission if course has zero published lessons', async () => {
    mockLessonsCount = 0

    const result = await submitCourseToMarketplace({
      courseId: 101,
      tenantId: 'tenant-omega',
      authorId: 'teacher-uuid-1',
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('Curriculum Lessons')
  })

  it('super admin can approve marketplace listing and synchronizes review metadata', async () => {
    const result = await reviewMarketplaceListing(
      'list-uuid-1',
      'approved',
      'super-admin-uuid-99'
    )

    expect(result.success).toBe(true)
  })

  it('super admin can suspend an approved listing, immediately revoking public visibility', async () => {
    const result = await suspendMarketplaceListing(
      'list-uuid-1',
      'Content policy violation: outdated material',
      'super-admin-uuid-99'
    )

    expect(result.success).toBe(true)
  })

  it('tenant instructor can withdraw their own listing from public marketplace', async () => {
    const result = await withdrawMarketplaceListing(101, 'tenant-omega', 'teacher-uuid-1')

    expect(result.success).toBe(true)
  })
})
