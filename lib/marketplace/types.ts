/**
 * Public Marketplace Type Definitions
 * Milestone 4 Slice 4.1
 */

export type MarketplaceListingStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'suspended'
  | 'withdrawn'

export type CourseLevel = 'all_levels' | 'beginner' | 'intermediate' | 'advanced'

export type MarketplaceSortOption = 'newest' | 'popular' | 'duration_asc' | 'duration_desc' | 'title_asc'

export interface MarketplaceListing {
  listing_id: string
  course_id: number
  tenant_id: string
  author_id: string | null
  slug: string
  title: string
  description: string | null
  short_description: string | null
  thumbnail_url: string | null
  trailer_url: string | null
  level: CourseLevel
  estimated_duration_minutes: number
  language: string
  category_id: number | null
  category_name: string | null
  tags: string[]
  learning_objectives: string[]
  publisher_name: string
  publisher_logo_url: string | null
  publisher_slug: string
  author_name: string | null
  author_avatar_url: string | null
  status: MarketplaceListingStatus
  is_published: boolean
  price_cents: number
  currency: string
  is_free: boolean
  featured: boolean
  rating_avg: number | null
  rating_count: number
  published_lesson_count: number
  preview_lesson_count: number
  submitted_at: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface MarketplaceSearchParams {
  search?: string
  category?: string
  level?: CourseLevel | 'all'
  duration?: 'under_2h' | '2h_to_5h' | 'over_5h' | 'all'
  sort?: MarketplaceSortOption
  page?: number
  pageSize?: number
  freeOnly?: boolean
  featuredOnly?: boolean
}

export interface MarketplaceSearchResult {
  listings: MarketplaceListing[]
  totalCount: number
  currentPage: number
  pageSize: number
  totalPages: number
  hasMore: boolean
}

export interface MarketplaceCategoryCount {
  name: string
  count: number
}

export interface PreviewLessonInfo {
  id: number
  course_id: number
  title: string
  sequence: number
  description: string | null
  summary: string | null
  video_url: string | null
  duration_minutes?: number
  is_preview: true
}
