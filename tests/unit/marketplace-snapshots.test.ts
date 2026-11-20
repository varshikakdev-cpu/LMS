import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createReviewSnapshot, detectMaterialEdits } from '@/lib/marketplace/snapshots'
import type { MarketplaceListing } from '@/lib/marketplace/types'

let mockSnapshotInserted: Record<string, unknown> | null = null

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === 'course_modules') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({
                data: [
                  { id: 10, title: 'Module 1: Foundations', sequence: 1 },
                  { id: 20, title: 'Module 2: Advanced Topics', sequence: 2 },
                ],
              }),
            }),
          }),
        }
      }
      if (table === 'lessons') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                order: vi.fn().mockResolvedValue({
                  data: [
                    { id: 1, module_id: 10, title: 'Introduction', sequence: 1, is_preview: true },
                    { id: 2, module_id: 10, title: 'Basics', sequence: 2, is_preview: false },
                    { id: 3, module_id: 20, title: 'Deep Dive', sequence: 3, is_preview: false },
                  ],
                }),
              }),
            }),
          }),
        }
      }
      if (table === 'marketplace_review_snapshots') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { revision_number: 2 },
                  }),
                }),
              }),
            }),
          }),
          insert: vi.fn((payload: Record<string, unknown>) => {
            mockSnapshotInserted = payload
            return {
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: {
                    ...payload,
                    snapshot_id: 'snap-uuid-123',
                    created_at: new Date().toISOString(),
                  },
                  error: null,
                }),
              }),
            }
          }),
        }
      }
      return {}
    }),
  })),
}))

describe('Marketplace Immutable Review Snapshots & Material Edit Detection', () => {
  beforeEach(() => {
    mockSnapshotInserted = null
  })

  const sampleListing: MarketplaceListing = {
    listing_id: 'list-101',
    course_id: 501,
    tenant_id: 'tenant-omega',
    author_id: 'author-1',
    slug: 'system-design-501',
    title: 'High Scale System Design',
    description: 'Master large scale systems, sharding, caching, and consensus algorithms.',
    short_description: 'Large scale system architecture.',
    thumbnail_url: 'https://images.example.com/sys.jpg',
    trailer_url: null,
    level: 'advanced',
    estimated_duration_minutes: 360,
    language: 'en',
    category_id: 1,
    category_name: 'Computer Science',
    tags: ['distributed-systems', 'architecture'],
    learning_objectives: ['Design Sharded Databases', 'Implement Caching Layers'],
    publisher_name: 'Omega Academy',
    publisher_logo_url: null,
    publisher_slug: 'omega',
    author_name: 'Dr. Architect',
    author_avatar_url: null,
    status: 'submitted',
    is_published: false,
    price_cents: 4900,
    currency: 'USD',
    is_free: false,
    featured: false,
    rating_avg: null,
    rating_count: 0,
    published_lesson_count: 3,
    preview_lesson_count: 1,
    version: 3,
    submitted_version: 3,
    approved_version: null,
    moderator_notes: null,
    quality_score: 1.0,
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

  it('creates an immutable review snapshot with next revision number and curriculum summary', async () => {
    const snapshot = await createReviewSnapshot({
      listing: sampleListing,
      decision: 'approved',
      decisionNotes: 'Meets high-scale standards.',
      reviewedBy: 'super-admin-77',
    })

    expect(snapshot).toBeDefined()
    expect(snapshot.revision_number).toBe(3) // 2 + 1
    expect(snapshot.decision).toBe('approved')
    expect(snapshot.decision_notes).toBe('Meets high-scale standards.')

    const snapData = mockSnapshotInserted?.snapshot_data as Record<string, unknown>
    expect(snapData.title).toBe('High Scale System Design')
    expect(snapData.price_cents).toBe(4900)

    const currSummary = snapData.curriculum_summary as Array<{ module_title: string; lessons: unknown[] }>
    expect(currSummary).toHaveLength(2)
    expect(currSummary[0].module_title).toBe('Module 1: Foundations')
  })

  it('detects material changes when title, pricing, difficulty, or objectives change', () => {
    const approvedSnapshot = {
      title: 'High Scale System Design',
      price_cents: 4900,
      level: 'advanced',
      preview_lesson_count: 1,
      learning_objectives: ['Design Sharded Databases', 'Implement Caching Layers'],
    }

    // No change
    expect(detectMaterialEdits(approvedSnapshot, sampleListing)).toEqual({
      isMaterial: false,
      changedFields: [],
    })

    // Title change
    const titleModified = { ...sampleListing, title: 'Ultra High Scale Architecture' }
    const titleCheck = detectMaterialEdits(approvedSnapshot, titleModified)
    expect(titleCheck.isMaterial).toBe(true)
    expect(titleCheck.changedFields).toContain('title')

    // Price change
    const priceModified = { ...sampleListing, price_cents: 9900 }
    const priceCheck = detectMaterialEdits(approvedSnapshot, priceModified)
    expect(priceCheck.isMaterial).toBe(true)
    expect(priceCheck.changedFields).toContain('price_cents')

    // Preview lessons change
    const previewModified = { ...sampleListing, preview_lesson_count: 0 }
    const previewCheck = detectMaterialEdits(approvedSnapshot, previewModified)
    expect(previewCheck.isMaterial).toBe(true)
    expect(previewCheck.changedFields).toContain('preview_lesson_count')
  })
})
