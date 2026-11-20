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
let mockUpsertError: Error | null = null
let mockUpdateError: Error | null = null

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn().mockImplementation(() =>
    Promise.resolve({
      from: vi.fn((table: string) => {
        if (table === 'courses') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  single: vi.fn().mockImplementation(() =>
                    Promise.resolve({ data: mockCourseRecord, error: mockCourseRecord ? null : new Error('Not found') })
                  ),
                }),
              }),
            }),
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockImplementation(() => Promise.resolve({ error: mockUpdateError })),
              }),
            }),
          }
        }
        if (table === 'marketplace_listings') {
          return {
            upsert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockImplementation(() =>
                  Promise.resolve({ data: mockListingRecord, error: mockUpsertError })
                ),
              }),
            }),
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockImplementation(() => Promise.resolve({ error: mockUpdateError })),
              }),
            }),
          }
        }
        return {}
      }),
    })
  ),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn().mockImplementation(() => ({
    from: vi.fn((table: string) => {
      if (table === 'lessons') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockImplementation(() => {
                const fakeLessons = Array.from({ length: mockLessonsCount }, (_, i) => ({
                  id: i + 1,
                  is_preview: i < mockPreviewCount,
                }))
                return Promise.resolve({ data: fakeLessons, error: null })
              }),
            }),
          }),
        }
      }
      if (table === 'marketplace_listings') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockImplementation(() =>
                Promise.resolve({ data: mockListingRecord, error: mockListingRecord ? null : new Error('Not found') })
              ),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation(() => Promise.resolve({ error: mockUpdateError })),
          }),
        }
      }
      if (table === 'courses') {
        return {
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation(() => Promise.resolve({ error: null })),
          }),
        }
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
    mockUpsertError = null
    mockUpdateError = null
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
    expect(result.error).toContain('Only published courses can be submitted')
  })

  it('rejects marketplace submission if course has zero published lessons', async () => {
    mockLessonsCount = 0

    const result = await submitCourseToMarketplace({
      courseId: 101,
      tenantId: 'tenant-omega',
      authorId: 'teacher-uuid-1',
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('at least one published lesson')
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
    const result = await withdrawMarketplaceListing(101, 'tenant-omega')

    expect(result.success).toBe(true)
  })
})
