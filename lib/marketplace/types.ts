/**
 * Public Marketplace Type Definitions
 * Milestone 4 Slice 4.2: Publishing Governance & Moderation
 */

export type MarketplaceListingStatus =
  | 'draft'
  | 'submitted'
  | 'pending_review'
  | 'under_review'
  | 'changes_requested'
  | 'approved'
  | 'rejected'
  | 'suspended'
  | 'withdrawn'
  | 'revision_pending'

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
  version: number
  submitted_version: number
  approved_version: number | null
  moderator_notes: string | null
  quality_score: number | null
  last_moderated_by: string | null
  last_moderated_at: string | null
  approved_snapshot: Record<string, unknown> | null
  submitted_at: string | null
  reviewed_at: string | null
  reviewed_by: string | null
  rejection_reason: string | null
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
  is_preview?: boolean
}

export type SnapshotDecision =
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'changes_requested'
  | 'suspended'
  | 'reinstated'
  | 'withdrawn'

export interface MarketplaceReviewSnapshot {
  snapshot_id: string
  listing_id: string
  course_id: number
  tenant_id: string
  revision_number: number
  snapshot_data: {
    title: string
    short_description: string | null
    description: string | null
    thumbnail_url: string | null
    trailer_url: string | null
    level: CourseLevel
    language: string
    category_id: number | null
    category_name: string | null
    tags: string[]
    learning_objectives: string[]
    price_cents: number
    currency: string
    is_free: boolean
    published_lesson_count: number
    preview_lesson_count: number
    curriculum_summary?: Array<{
      module_id?: number
      module_title: string
      lessons: Array<{ id: number; title: string; is_preview: boolean }>
    }>
  }
  decision: SnapshotDecision
  decision_notes: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
}

export interface MarketplaceModerationAuditLog {
  log_id: string
  listing_id: string
  course_id: number | null
  tenant_id: string | null
  action: string
  previous_status: MarketplaceListingStatus | null
  new_status: MarketplaceListingStatus
  actor_id: string
  actor_role: string
  notes: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export interface QualityChecklistItem {
  id: string
  label: string
  description: string
  passed: boolean
  required: boolean
  details?: string
}

export interface MarketplaceQualityChecklist {
  courseId: number
  score: number // 0 to 100
  allRequiredPassed: boolean
  items: QualityChecklistItem[]
}

export type ModerationAction =
  | 'claim_review'
  | 'approve'
  | 'request_changes'
  | 'reject'
  | 'suspend'
  | 'reinstate'

// ============================================================================
// Marketplace Cart & Checkout Types (Milestone 4 Slice 4.3)
// ============================================================================

export interface MarketplaceCartItem {
  id: string
  user_id: string
  listing_id: string
  course_id: number
  seller_tenant_id: string
  added_at: string
  listing?: MarketplaceListing
  course_title?: string
  course_slug?: string
  thumbnail_url?: string | null
  seller_name?: string
  seller_slug?: string
  price: number
  currency: string
  is_free: boolean
  is_available: boolean
  already_owned: boolean
}

export interface SellerCartGroup {
  seller_tenant_id: string
  seller_name: string
  items: MarketplaceCartItem[]
  subtotal: number
}

export interface MarketplaceCartSummary {
  items: MarketplaceCartItem[]
  item_count: number
  total_amount: number
  currency: string
  is_free_checkout: boolean
  has_unavailable_items: boolean
  has_already_owned_items: boolean
  grouped_by_seller: SellerCartGroup[]
}

export type MarketplaceOrderStatus =
  | 'checkout_started'
  | 'awaiting_payment'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'refunded'
  | 'partially_refunded'

export interface MarketplaceOrderItem {
  id: string
  order_id: string
  listing_id: string
  course_id: number
  seller_tenant_id: string
  seller_id?: string | null
  price: number
  currency: string
  status: 'pending' | 'fulfilled' | 'revoked' | 'failed'
  entitlement_id: number | null
  fulfilled_at: string | null
  course_title?: string
  seller_name?: string
}

export interface MarketplaceOrder {
  id: string
  order_number: string
  buyer_id: string
  status: MarketplaceOrderStatus
  currency: string
  total_amount: number
  total_minor_units: number
  is_free: boolean
  transaction_id: number | null
  payment_provider: string | null
  idempotency_key: string | null
  created_at: string
  updated_at: string
  completed_at: string | null
  metadata: Record<string, unknown>
  items?: MarketplaceOrderItem[]
}

export type SimulatedPaymentScenario =
  | 'success'
  | 'decline'
  | 'user_cancel'
  | 'timeout'
  | 'full_refund'
  | 'partial_refund'

export type ReviewStatus = 'pending' | 'published' | 'flagged' | 'hidden' | 'removed'

export interface MarketplaceReview {
  review_id: number
  course_id: number
  user_id: string
  rating: number
  review_text: string | null
  status: ReviewStatus
  is_verified_enrollment: boolean
  is_verified_purchase: boolean
  order_id: string | null
  helpful_count: number
  instructor_response: string | null
  instructor_response_at: string | null
  reported_count: number
  created_at: string
  updated_at: string | null
  reviewer_name: string
  reviewer_avatar_url?: string | null
}

export interface CourseRatingSummary {
  course_id: number
  total_reviews: number
  average_rating: number
  distribution: {
    1: number
    2: number
    3: number
    4: number
    5: number
  }
  distribution_percentages: {
    1: number
    2: number
    3: number
    4: number
    5: number
  }
}

export interface ReviewEligibility {
  eligible: boolean
  is_verified_enrollment: boolean
  is_verified_purchase: boolean
  reason?: string
  existing_review?: MarketplaceReview | null
}

export type ReviewAbuseReason = 'spam' | 'offensive' | 'fake' | 'harassment' | 'off_topic' | 'other'

export type ReviewModerationAction = 'flag' | 'hide' | 'restore' | 'remove' | 'dismiss_report' | 'reinstate'

export interface SubmitReviewParams {
  courseId: number
  userId: string
  rating: number
  reviewText?: string | null
}

export interface UpdateReviewParams {
  reviewId: number
  userId: string
  rating: number
  reviewText?: string | null
}

export interface ReportReviewParams {
  reviewId: number
  reporterId: string
  reason: ReviewAbuseReason
  details?: string | null
}

export interface ModerateReviewParams {
  reviewId: number
  moderatorId: string
  action: ReviewModerationAction
  reason: string
}


