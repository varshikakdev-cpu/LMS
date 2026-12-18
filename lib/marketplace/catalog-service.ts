/**
 * Public Marketplace Catalog Service
 * Milestone 4 Slice 4.1
 *
 * Provides high-performance, cross-tenant public course discovery.
 * Strictly queries approved and published marketplace listings only.
 */

import { unstable_cache } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type {
  MarketplaceListing,
  MarketplaceSearchParams,
  MarketplaceSearchResult,
  MarketplaceCategoryCount,
  PreviewLessonInfo,
} from './types'

const DEFAULT_PAGE_SIZE = 12

/**
 * Searches and filters approved public marketplace listings.
 * Runs with standard client respecting RLS: only approved, published listings are visible.
 */
export async function getMarketplaceListings(
  params: MarketplaceSearchParams = {}
): Promise<MarketplaceSearchResult> {
  const supabase = await createClient()

  const page = Math.max(1, params.page || 1)
  const pageSize = Math.min(50, Math.max(1, params.pageSize || DEFAULT_PAGE_SIZE))
  const offset = (page - 1) * pageSize

  // Build query on approved, published listings (including approved courses with revision pending)
  let query = supabase
    .from('marketplace_listings')
    .select('*', { count: 'exact' })
    .in('status', ['approved', 'revision_pending'])
    .eq('is_published', true)

  // 1. Full-text / ilike search
  if (params.search) {
    const sanitized = params.search.replace(/[%_\\]/g, '').trim()
    if (sanitized) {
      query = query.or(
        `title.ilike.%${sanitized}%,description.ilike.%${sanitized}%,short_description.ilike.%${sanitized}%,publisher_name.ilike.%${sanitized}%`
      )
    }
  }

  // 2. Category filter
  if (params.category && params.category !== 'all') {
    query = query.eq('category_name', params.category)
  }

  // 3. Level filter
  if (params.level && params.level !== 'all') {
    query = query.eq('level', params.level)
  }

  // 4. Duration filter
  if (params.duration && params.duration !== 'all') {
    if (params.duration === 'under_2h') {
      query = query.lte('estimated_duration_minutes', 120)
    } else if (params.duration === '2h_to_5h') {
      query = query.gt('estimated_duration_minutes', 120).lte('estimated_duration_minutes', 300)
    } else if (params.duration === 'over_5h') {
      query = query.gt('estimated_duration_minutes', 300)
    }
  }

  // 5. Free only filter
  if (params.freeOnly) {
    query = query.eq('is_free', true)
  }

  // 6. Featured only filter
  if (params.featuredOnly) {
    query = query.eq('featured', true)
  }

  // 7. Sorting
  const sort = params.sort || 'newest'
  switch (sort) {
    case 'popular':
      query = query
        .order('rating_count', { ascending: false })
        .order('rating_avg', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false })
      break
    case 'duration_asc':
      query = query.order('estimated_duration_minutes', { ascending: true })
      break
    case 'duration_desc':
      query = query.order('estimated_duration_minutes', { ascending: false })
      break
    case 'title_asc':
      query = query.order('title', { ascending: true })
      break
    case 'newest':
    default:
      query = query.order('created_at', { ascending: false })
      break
  }

  // 8. Pagination
  query = query.range(offset, offset + pageSize - 1)

  const { data, count, error } = await query

  if (error) {
    console.error('Error fetching marketplace listings:', error)
    return {
      listings: [],
      totalCount: 0,
      currentPage: page,
      pageSize,
      totalPages: 0,
      hasMore: false,
    }
  }

  const listings = (data || []) as unknown as MarketplaceListing[]
  const totalCount = count || 0
  const totalPages = Math.ceil(totalCount / pageSize)

  return {
    listings,
    totalCount,
    currentPage: page,
    pageSize,
    totalPages,
    hasMore: page < totalPages,
  }
}

/**
 * Retrieves a single approved marketplace listing by SEO slug or course ID.
 */
export async function getMarketplaceListing(
  slugOrId: string | number
): Promise<MarketplaceListing | null> {
  const supabase = await createClient()

  let query = supabase
    .from('marketplace_listings')
    .select('*')
    .in('status', ['approved', 'revision_pending'])
    .eq('is_published', true)

  if (typeof slugOrId === 'number' || /^\d+$/.test(String(slugOrId))) {
    query = query.eq('course_id', Number(slugOrId))
  } else {
    query = query.eq('slug', String(slugOrId))
  }

  const { data, error } = await query.maybeSingle()

  if (error || !data) {
    return null
  }

  return data as unknown as MarketplaceListing
}

async function fetchMarketplaceCategories(): Promise<MarketplaceCategoryCount[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('marketplace_listings')
    .select('category_name')
    .eq('status', 'approved')
    .eq('is_published', true)
    .not('category_name', 'is', null)

  if (error || !data) {
    return []
  }

  const counts: Record<string, number> = {}
  for (const row of data) {
    const name = row.category_name
    if (name) {
      counts[name] = (counts[name] || 0) + 1
    }
  }

  return Object.entries(counts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
}

const getCachedMarketplaceCategories = unstable_cache(
  async (): Promise<MarketplaceCategoryCount[]> => {
    const supabase = createAdminClient()

    const { data, error } = await supabase
      .from('marketplace_listings')
      .select('category_name')
      .eq('status', 'approved')
      .eq('is_published', true)
      .not('category_name', 'is', null)

    if (error || !data) {
      return []
    }

    const counts: Record<string, number> = {}
    for (const row of data) {
      const name = row.category_name
      if (name) {
        counts[name] = (counts[name] || 0) + 1
      }
    }

    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
  },
  ['marketplace-categories'],
  { revalidate: 300 },
)

/**
 * Returns distinct category counts across all approved marketplace listings.
 */
export async function getMarketplaceCategories(): Promise<MarketplaceCategoryCount[]> {
  try {
    return await getCachedMarketplaceCategories()
  } catch {
    return fetchMarketplaceCategories()
  }
}

/**
 * Retrieves featured marketplace courses for the root landing page.
 */
export async function getFeaturedMarketplaceListings(limit = 6): Promise<MarketplaceListing[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('marketplace_listings')
    .select('*')
    .in('status', ['approved', 'revision_pending'])
    .eq('is_published', true)
    .order('featured', { ascending: false })
    .order('rating_count', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error || !data) {
    return []
  }

  return data as unknown as MarketplaceListing[]
}

/**
 * Fetches preview lessons for an approved marketplace course.
 * CRITICAL SECURITY GUARANTEE: Queries ONLY lessons with is_preview = true.
 * Unreleased or non-preview lessons are completely excluded.
 */
export async function getMarketplacePreviewLessons(
  courseId: number
): Promise<PreviewLessonInfo[]> {
  const adminClient = createAdminClient()

  const { data, error } = await adminClient
    .from('lessons')
    .select('id, course_id, title, sequence, description, summary, video_url')
    .eq('course_id', courseId)
    .eq('status', 'published')
    .eq('is_preview', true)
    .order('sequence', { ascending: true })

  if (error || !data) {
    return []
  }

  return data.map((l) => ({
    ...l,
    is_preview: true as const,
  }))
}
