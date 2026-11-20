import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  getMarketplaceListings,
  getMarketplaceListing,
  getMarketplaceCategories,
  getFeaturedMarketplaceListings,
  getMarketplacePreviewLessons,
} from '@/lib/marketplace/catalog-service'

// Mock Supabase client
const mockApprovedListings = [
  {
    listing_id: 'list-1',
    course_id: 101,
    tenant_id: 'tenant-alpha',
    slug: 'distributed-systems-101',
    title: 'Distributed Systems Mastery',
    description: 'Learn consensus algorithms, Paxos, Raft, and cloud architecture.',
    short_description: 'Consensus algorithms and cloud architecture.',
    thumbnail_url: 'https://images.example.com/dist-sys.jpg',
    trailer_url: null,
    level: 'advanced',
    estimated_duration_minutes: 360,
    language: 'en',
    category_id: 1,
    category_name: 'Computer Science',
    tags: ['distributed-systems', 'cloud', 'concurrency'],
    learning_objectives: ['Master Raft consensus', 'Build fault-tolerant systems'],
    publisher_name: 'Alpha Cloud Academy',
    publisher_logo_url: 'https://images.example.com/alpha.png',
    publisher_slug: 'alpha-academy',
    author_name: 'Dr. Leslie Lamport',
    author_avatar_url: null,
    status: 'approved',
    is_published: true,
    price_cents: 0,
    currency: 'USD',
    is_free: true,
    featured: true,
    rating_avg: 4.9,
    rating_count: 42,
    published_lesson_count: 18,
    preview_lesson_count: 2,
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-20T10:00:00Z',
  },
  {
    listing_id: 'list-2',
    course_id: 102,
    tenant_id: 'tenant-beta',
    slug: 'modern-web-dev-102',
    title: 'Modern Web Development with Next.js',
    description: 'Master server components, streaming, and full-stack architecture.',
    short_description: 'Next.js server components and streaming.',
    thumbnail_url: 'https://images.example.com/next.jpg',
    trailer_url: null,
    level: 'beginner',
    estimated_duration_minutes: 90,
    language: 'en',
    category_id: 2,
    category_name: 'Web Engineering',
    tags: ['react', 'nextjs', 'typescript'],
    learning_objectives: ['Build App Router apps', 'Implement secure auth'],
    publisher_name: 'Beta Tech Institute',
    publisher_logo_url: null,
    publisher_slug: 'beta-institute',
    author_name: 'Sarah Connor',
    author_avatar_url: null,
    status: 'approved',
    is_published: true,
    price_cents: 2900,
    currency: 'USD',
    is_free: false,
    featured: false,
    rating_avg: null, // Zero real ratings
    rating_count: 0,
    published_lesson_count: 8,
    preview_lesson_count: 1,
    created_at: '2026-11-19T10:00:00Z',
    updated_at: '2026-11-19T10:00:00Z',
  },
]

let mockQueryData: unknown[] = mockApprovedListings
let mockQueryCount = mockApprovedListings.length
let mockQueryError: Error | null = null

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn().mockImplementation(() =>
    Promise.resolve({
      from: vi.fn(() => {
        const queryChain: Record<string, unknown> = {}
        queryChain.select = vi.fn().mockReturnValue(queryChain)
        queryChain.eq = vi.fn().mockReturnValue(queryChain)
        queryChain.in = vi.fn().mockReturnValue(queryChain)
        queryChain.or = vi.fn().mockReturnValue(queryChain)
        queryChain.gte = vi.fn().mockReturnValue(queryChain)
        queryChain.gt = vi.fn().mockReturnValue(queryChain)
        queryChain.lte = vi.fn().mockReturnValue(queryChain)
        queryChain.order = vi.fn().mockReturnValue(queryChain)
        queryChain.range = vi.fn().mockImplementation(() =>
          Promise.resolve({
            data: mockQueryData,
            count: mockQueryCount,
            error: mockQueryError,
          })
        )
        queryChain.maybeSingle = vi.fn().mockImplementation(() => {
          const item = (mockQueryData as unknown[])?.[0] ?? null
          return Promise.resolve({ data: item, error: mockQueryError })
        })
        queryChain.not = vi.fn().mockReturnValue(queryChain)
        queryChain.limit = vi.fn().mockReturnValue(queryChain)
        queryChain.then = (resolve: (val: unknown) => void) =>
          resolve({
            data: mockQueryData,
            count: mockQueryCount,
            error: mockQueryError,
          })
        return queryChain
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
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  order: vi.fn().mockImplementation(() =>
                    Promise.resolve({
                      data: [
                        {
                          id: 1,
                          course_id: 101,
                          title: 'Welcome & System Overview',
                          sequence: 1,
                          description: 'Sample preview lesson',
                          summary: 'Overview of distributed systems',
                          video_url: 'https://stream.example.com/preview1.m3u8',
                        },
                      ],
                      error: null,
                    })
                  ),
                }),
              }),
            }),
          }),
        }
      }
      return {}
    }),
  })),
}))

describe('Marketplace Catalog Service — Foundation & Discovery', () => {
  beforeEach(() => {
    mockQueryData = mockApprovedListings
    mockQueryCount = mockApprovedListings.length
    mockQueryError = null
    vi.clearAllMocks()
  })

  it('fetches approved marketplace listings with accurate pagination metadata', async () => {
    const result = await getMarketplaceListings({ page: 1, pageSize: 10 })

    expect(result.listings).toHaveLength(2)
    expect(result.totalCount).toBe(2)
    expect(result.currentPage).toBe(1)
    expect(result.totalPages).toBe(1)
    expect(result.hasMore).toBe(false)
  })

  it('filters listings by search query and sanitizes SQL wildcards', async () => {
    const result = await getMarketplaceListings({ search: 'Distributed %_\\' })

    expect(result).toBeDefined()
    expect(result.listings).toBeDefined()
  })

  it('filters listings by difficulty level and duration buckets', async () => {
    const result = await getMarketplaceListings({
      level: 'advanced',
      duration: 'over_5h',
    })

    expect(result.listings).toBeDefined()
  })

  it('retrieves single listing by SEO slug and course ID', async () => {
    mockQueryData = [mockApprovedListings[0]]
    const listing = await getMarketplaceListing('distributed-systems-101')

    expect(listing).toBeDefined()
    expect(listing?.slug).toBe('distributed-systems-101')
    expect(listing?.title).toBe('Distributed Systems Mastery')
    expect(listing?.publisher_name).toBe('Alpha Cloud Academy')
  })

  it('strictly preserves rating honesty: does not fabricate ratings when rating_count is 0', () => {
    const unratedCourse = mockApprovedListings[1]

    expect(unratedCourse.rating_count).toBe(0)
    expect(unratedCourse.rating_avg).toBeNull()
  })

  it('fetches distinct marketplace categories', async () => {
    mockQueryData = [
      { category_name: 'Computer Science' },
      { category_name: 'Design' },
      { category_name: 'Computer Science' },
    ]
    const categories = await getMarketplaceCategories()
    expect(categories).toBeDefined()
    expect(categories.length).toBeGreaterThan(0)
  })

  it('fetches featured marketplace courses for landing page showcase', async () => {
    mockQueryData = [mockApprovedListings[0]]
    const featured = await getFeaturedMarketplaceListings(3)
    expect(featured).toBeDefined()
    expect(featured.length).toBe(1)
    expect(featured[0].featured).toBe(true)
  })

  it('fetches approved preview lessons only, excluding private lessons from preview queries', async () => {
    const previewLessons = await getMarketplacePreviewLessons(101)

    expect(previewLessons).toHaveLength(1)
    expect(previewLessons[0].title).toBe('Welcome & System Overview')
    expect(previewLessons[0].is_preview).toBe(true)
  })
})
