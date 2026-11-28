/**
 * Marketplace Verified Reviews Service
 * Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
 *
 * Implements authoritative course reviews, learner eligibility verification,
 * server-side ratings aggregation, privacy-safe reviewer display, and abuse reporting.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/lib/database.types'
import type {
  MarketplaceReview,
  CourseRatingSummary,
  ReviewEligibility,
  SubmitReviewParams,
  UpdateReviewParams,
  ReportReviewParams,
} from './types'

export interface GetCourseReviewsOptions {
  page?: number
  pageSize?: number
  rating?: number
  sort?: 'recent' | 'highest' | 'lowest' | 'helpful'
}

/**
 * Sanitizes user review text to prevent HTML injection and XSS
 */
export function sanitizeReviewText(text?: string | null): string | null {
  if (!text) return null
  const trimmed = text.trim()
  if (!trimmed) return null

  // Strip dangerous HTML tags and script elements
  const sanitized = trimmed
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<[^>]+>/g, '') // Strip remaining HTML tags
    .trim()

  return sanitized.length > 2000 ? sanitized.substring(0, 2000) : sanitized
}

/**
 * Formats user display name to protect privacy (e.g. "Alex Miller" -> "Alex M.", or "Verified Learner")
 */
export function formatPrivacySafeName(fullName?: string | null, username?: string | null): string {
  if (fullName && fullName.trim()) {
    const parts = fullName.trim().split(/\s+/)
    if (parts.length === 1) {
      return parts[0]
    }
    const firstName = parts[0]
    const lastInitial = parts[parts.length - 1][0]?.toUpperCase()
    return `${firstName} ${lastInitial}.`
  }
  if (username && username.trim()) {
    return username.trim()
  }
  return 'Verified Learner'
}

/**
 * Checks whether an authenticated learner is eligible to submit or edit a review for a course
 */
export async function checkReviewEligibility(
  courseId: number,
  userId?: string | null
): Promise<ReviewEligibility> {
  if (!userId) {
    return {
      eligible: false,
      is_verified_enrollment: false,
      is_verified_purchase: false,
      reason: 'Authentication required: You must be logged in to review courses.',
    }
  }

  const supabase = createAdminClient()

  // 1. Verify course existence and author
  const { data: course, error: courseErr } = await supabase
    .from('courses')
    .select('course_id, author_id, tenant_id')
    .eq('course_id', courseId)
    .single()

  if (courseErr || !course) {
    return {
      eligible: false,
      is_verified_enrollment: false,
      is_verified_purchase: false,
      reason: 'Course not found or inactive.',
    }
  }

  // 2. Conflict of interest: Course author cannot review their own course
  if (course.author_id === userId) {
    return {
      eligible: false,
      is_verified_enrollment: false,
      is_verified_purchase: false,
      reason: 'Conflict of interest: Course instructors cannot review their own courses.',
    }
  }

  // 3. Conflict of interest: Institutional staff / teachers cannot review school courses
  if (course.tenant_id) {
    const { data: tenantUser } = await supabase
      .from('tenant_users')
      .select('role')
      .eq('tenant_id', course.tenant_id)
      .eq('user_id', userId)
      .in('role', ['admin', 'owner', 'teacher', 'instructor'])
      .maybeSingle()

    if (tenantUser) {
      return {
        eligible: false,
        is_verified_enrollment: false,
        is_verified_purchase: false,
        reason: 'Conflict of interest: School staff and instructors cannot review courses from their own academy.',
      }
    }
  }

  // 4. Verify enrollment or entitlement
  const { data: enrollment } = await supabase
    .from('enrollments')
    .select('id, status')
    .eq('course_id', courseId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle()

  const { data: entitlement } = await supabase
    .from('entitlements')
    .select('id, status')
    .eq('course_id', courseId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle()

  if (!enrollment && !entitlement) {
    return {
      eligible: false,
      is_verified_enrollment: false,
      is_verified_purchase: false,
      reason: 'Review eligibility required: Only actively enrolled learners may submit a review.',
    }
  }

  // 5. Determine whether enrollment represents a verified commercial purchase
  let isVerifiedPurchase = false
  const { data: orderItem } = await supabase
    .from('marketplace_order_items')
    .select('order_id, marketplace_orders!inner(buyer_id, status, payment_method)')
    .eq('course_id', courseId)
    .eq('marketplace_orders.buyer_id', userId)
    .eq('marketplace_orders.status', 'completed')
    .neq('marketplace_orders.payment_method', 'simulated')
    .maybeSingle()

  if (orderItem) {
    isVerifiedPurchase = true
  }

  // 6. Check if user already submitted a review
  const { data: existingReviewRow } = await supabase
    .from('reviews')
    .select('*')
    .eq('entity_type', 'courses')
    .eq('entity_id', courseId)
    .eq('user_id', userId)
    .maybeSingle()

  let existingReview: MarketplaceReview | null = null
  if (existingReviewRow) {
    existingReview = {
      review_id: Number(existingReviewRow.id ?? (existingReviewRow as { review_id?: number }).review_id),
      course_id: courseId,
      user_id: existingReviewRow.user_id,
      rating: existingReviewRow.rating,
      review_text: existingReviewRow.review_text,
      status: existingReviewRow.status as MarketplaceReview['status'],
      is_verified_enrollment: existingReviewRow.is_verified_enrollment ?? true,
      is_verified_purchase: existingReviewRow.is_verified_purchase ?? false,
      order_id: existingReviewRow.order_id ?? null,
      helpful_count: existingReviewRow.helpful_count ?? 0,
      instructor_response: existingReviewRow.instructor_response ?? null,
      instructor_response_at: existingReviewRow.instructor_response_at ?? null,
      reported_count: existingReviewRow.reported_count ?? 0,
      created_at: existingReviewRow.created_at || new Date().toISOString(),
      updated_at: existingReviewRow.updated_at ?? null,
      reviewer_name: 'You',
    }
  }

  return {
    eligible: true,
    is_verified_enrollment: true,
    is_verified_purchase: isVerifiedPurchase,
    existing_review: existingReview,
  }
}

/**
 * Submits a new course review
 */
export async function submitCourseReview(params: SubmitReviewParams): Promise<{
  success: boolean
  review?: MarketplaceReview
  error?: string
}> {
  const { courseId, userId, rating, reviewText } = params

  if (rating < 1 || rating > 5 || !Number.isInteger(rating)) {
    return { success: false, error: 'Rating must be an integer between 1 and 5.' }
  }

  const eligibility = await checkReviewEligibility(courseId, userId)
  if (!eligibility.eligible) {
    return { success: false, error: eligibility.reason || 'User is not eligible to review this course.' }
  }

  if (eligibility.existing_review) {
    return {
      success: false,
      error: 'You have already reviewed this course. Please edit your existing review instead.',
    }
  }

  const sanitizedText = sanitizeReviewText(reviewText)
  if (sanitizedText && sanitizedText.length < 10) {
    return { success: false, error: 'Text review must be at least 10 characters if provided.' }
  }

  const supabase = createAdminClient()

  const insertPayload = {
    entity_type: 'courses',
    entity_id: courseId,
    user_id: userId,
    rating,
    review_text: sanitizedText,
    status: 'published',
    is_verified_enrollment: true,
    is_verified_purchase: eligibility.is_verified_purchase,
    helpful_count: 0,
    reported_count: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  const { data: inserted, error: insertErr } = await supabase
    .from('reviews')
    .insert(insertPayload as unknown as Database['public']['Tables']['reviews']['Insert'])
    .select('*')
    .single()

  if (insertErr || !inserted) {
    return { success: false, error: insertErr?.message || 'Failed to submit review.' }
  }

  // Trigger aggregate recalculation
  await recalculateCourseRatingAggregates(courseId)

  return {
    success: true,
    review: {
      review_id: Number(inserted.id ?? (inserted as { review_id?: number }).review_id),
      course_id: courseId,
      user_id: inserted.user_id,
      rating: inserted.rating,
      review_text: inserted.review_text,
      status: inserted.status as MarketplaceReview['status'],
      is_verified_enrollment: inserted.is_verified_enrollment,
      is_verified_purchase: inserted.is_verified_purchase,
      order_id: inserted.order_id ?? null,
      helpful_count: inserted.helpful_count,
      instructor_response: inserted.instructor_response ?? null,
      instructor_response_at: inserted.instructor_response_at ?? null,
      reported_count: inserted.reported_count,
      created_at: inserted.created_at || new Date().toISOString(),
      updated_at: inserted.updated_at,
      reviewer_name: 'You',
    },
  }
}

/**
 * Updates an existing course review and logs history
 */
export async function updateCourseReview(params: UpdateReviewParams): Promise<{
  success: boolean
  review?: MarketplaceReview
  error?: string
}> {
  const { reviewId, userId, rating, reviewText } = params

  if (rating < 1 || rating > 5 || !Number.isInteger(rating)) {
    return { success: false, error: 'Rating must be an integer between 1 and 5.' }
  }

  const sanitizedText = sanitizeReviewText(reviewText)
  if (sanitizedText && sanitizedText.length < 10) {
    return { success: false, error: 'Text review must be at least 10 characters if provided.' }
  }

  const supabase = createAdminClient()

  // Fetch current review
  const { data: current, error: fetchErr } = await supabase
    .from('reviews')
    .select('*')
    .or(`id.eq.${reviewId},review_id.eq.${reviewId}`)
    .maybeSingle()

  if (fetchErr || !current) {
    return { success: false, error: 'Review not found.' }
  }

  // Ownership verification
  if (current.user_id !== userId) {
    return { success: false, error: 'Unauthorized: You can only edit your own reviews.' }
  }

  // Block edit if review was permanently removed by moderator
  if (current.status === 'removed') {
    return { success: false, error: 'Cannot edit a review that was removed by moderation.' }
  }

  // Record edit history
  await supabase.from('review_edit_history').insert({
    review_id: Number(current.id ?? (current as { review_id?: number }).review_id),
    user_id: userId,
    previous_rating: current.rating,
    previous_text: current.review_text,
    new_rating: rating,
    new_text: sanitizedText,
    edited_at: new Date().toISOString(),
  } as Database['public']['Tables']['review_edit_history']['Insert'])

  // Update review
  const { data: updated, error: updateErr } = await supabase
    .from('reviews')
    .update({
      rating,
      review_text: sanitizedText,
      updated_at: new Date().toISOString(),
    } as Database['public']['Tables']['reviews']['Update'])
    .or(`id.eq.${reviewId},review_id.eq.${reviewId}`)
    .select('*')
    .single()

  if (updateErr || !updated) {
    return { success: false, error: updateErr?.message || 'Failed to update review.' }
  }

  // Trigger aggregate recalculation
  await recalculateCourseRatingAggregates(current.entity_id)

  return {
    success: true,
    review: {
      review_id: Number(updated.id ?? (updated as { review_id?: number }).review_id),
      course_id: updated.entity_id,
      user_id: updated.user_id,
      rating: updated.rating,
      review_text: updated.review_text,
      status: updated.status as MarketplaceReview['status'],
      is_verified_enrollment: updated.is_verified_enrollment,
      is_verified_purchase: updated.is_verified_purchase,
      order_id: updated.order_id ?? null,
      helpful_count: updated.helpful_count,
      instructor_response: updated.instructor_response ?? null,
      instructor_response_at: updated.instructor_response_at ?? null,
      reported_count: updated.reported_count,
      created_at: updated.created_at || new Date().toISOString(),
      updated_at: updated.updated_at,
      reviewer_name: 'You',
    },
  }
}

/**
 * Submits an abuse report for an inappropriate or fraudulent review
 */
export async function reportCourseReview(params: ReportReviewParams): Promise<{
  success: boolean
  error?: string
}> {
  const { reviewId, reporterId, reason, details } = params

  const supabase = createAdminClient()

  // Fetch target review
  const { data: review, error: fetchErr } = await supabase
    .from('reviews')
    .select('id, user_id, reported_count, status')
    .or(`id.eq.${reviewId},review_id.eq.${reviewId}`)
    .maybeSingle()

  if (fetchErr || !review) {
    return { success: false, error: 'Review not found.' }
  }

  // Cannot report own review
  if (review.user_id === reporterId) {
    return { success: false, error: 'You cannot report your own review.' }
  }

  // Check if reporter already reported this review
  const targetId = Number(review.id ?? (review as { review_id?: number }).review_id)
  const { data: existingReport } = await supabase
    .from('review_abuse_reports')
    .select('id')
    .eq('review_id', targetId)
    .eq('reporter_id', reporterId)
    .maybeSingle()

  if (existingReport) {
    return { success: false, error: 'You have already reported this review.' }
  }

  // Insert report
  const { error: insertErr } = await supabase.from('review_abuse_reports').insert({
    review_id: targetId,
    reporter_id: reporterId,
    reason,
    details: details?.trim() || null,
    status: 'pending',
    created_at: new Date().toISOString(),
  } as Database['public']['Tables']['review_abuse_reports']['Insert'])

  if (insertErr) {
    return { success: false, error: insertErr.message }
  }

  // Increment reported_count
  const newCount = (review.reported_count || 0) + 1
  const updatePayload: Database['public']['Tables']['reviews']['Update'] = { reported_count: newCount }
  if (newCount >= 3 && review.status === 'published') {
    updatePayload.status = 'flagged'
  }

  await supabase
    .from('reviews')
    .update(updatePayload)
    .or(`id.eq.${reviewId},review_id.eq.${reviewId}`)

  return { success: true }
}

/**
 * Fetches published reviews for a course with pagination, sort, and rating filters
 */
export async function getCourseReviews(
  courseId: number,
  options?: GetCourseReviewsOptions
): Promise<{
  reviews: MarketplaceReview[]
  total: number
  page: number
  pageSize: number
}> {
  const page = Math.max(1, options?.page || 1)
  const pageSize = Math.min(50, Math.max(1, options?.pageSize || 10))
  const offset = (page - 1) * pageSize

  const supabase = createAdminClient()

  let query = supabase
    .from('reviews')
    .select('*', { count: 'exact' })
    .eq('entity_type', 'courses')
    .eq('entity_id', courseId)
    .eq('status', 'published')

  if (options?.rating && options.rating >= 1 && options.rating <= 5) {
    query = query.eq('rating', options.rating)
  }

  switch (options?.sort) {
    case 'highest':
      query = query.order('rating', { ascending: false }).order('created_at', { ascending: false })
      break
    case 'lowest':
      query = query.order('rating', { ascending: true }).order('created_at', { ascending: false })
      break
    case 'helpful':
      query = query.order('helpful_count', { ascending: false }).order('created_at', { ascending: false })
      break
    case 'recent':
    default:
      query = query.order('created_at', { ascending: false })
      break
  }

  query = query.range(offset, offset + pageSize - 1)

  const { data: rows, count, error } = await query

  if (error || !rows) {
    return { reviews: [], total: 0, page, pageSize }
  }

  // Fetch privacy-safe names for reviewers
  const userIds = Array.from(new Set(rows.map((r) => r.user_id)))
  const profileMap = new Map<string, { full_name: string | null; username: string | null; avatar_url: string | null }>()

  if (userIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, full_name, username, avatar_url')
      .in('id', userIds)

    if (profiles) {
      for (const p of profiles) {
        profileMap.set(p.id, p)
      }
    }
  }

  const reviews: MarketplaceReview[] = rows.map((r) => {
    const profile = profileMap.get(r.user_id)
    return {
      review_id: Number(r.id ?? (r as { review_id?: number }).review_id),
      course_id: courseId,
      user_id: r.user_id,
      rating: r.rating,
      review_text: r.review_text,
      status: r.status as MarketplaceReview['status'],
      is_verified_enrollment: r.is_verified_enrollment ?? true,
      is_verified_purchase: r.is_verified_purchase ?? false,
      order_id: r.order_id ?? null,
      helpful_count: r.helpful_count ?? 0,
      instructor_response: r.instructor_response ?? null,
      instructor_response_at: r.instructor_response_at ?? null,
      reported_count: r.reported_count ?? 0,
      created_at: r.created_at || new Date().toISOString(),
      updated_at: r.updated_at ?? null,
      reviewer_name: formatPrivacySafeName(profile?.full_name, profile?.username),
      reviewer_avatar_url: profile?.avatar_url ?? null,
    }
  })

  return {
    reviews,
    total: count ?? reviews.length,
    page,
    pageSize,
  }
}

/**
 * Fetches authoritative rating aggregates for a course
 */
export async function getCourseRatingSummary(courseId: number): Promise<CourseRatingSummary | null> {
  const supabase = createAdminClient()

  const { data: aggregate } = await supabase
    .from('course_rating_aggregates')
    .select('*')
    .eq('course_id', courseId)
    .maybeSingle()

  if (!aggregate || aggregate.total_reviews === 0) {
    return null
  }

  const total = aggregate.total_reviews
  const dist = {
    1: aggregate.star_1_count || 0,
    2: aggregate.star_2_count || 0,
    3: aggregate.star_3_count || 0,
    4: aggregate.star_4_count || 0,
    5: aggregate.star_5_count || 0,
  }

  const percentages = {
    1: total > 0 ? Math.round((dist[1] / total) * 100) : 0,
    2: total > 0 ? Math.round((dist[2] / total) * 100) : 0,
    3: total > 0 ? Math.round((dist[3] / total) * 100) : 0,
    4: total > 0 ? Math.round((dist[4] / total) * 100) : 0,
    5: total > 0 ? Math.round((dist[5] / total) * 100) : 0,
  }

  return {
    course_id: courseId,
    total_reviews: total,
    average_rating: Number(aggregate.average_rating),
    distribution: dist,
    distribution_percentages: percentages,
  }
}

/**
 * Authoritatively calculates and updates rating aggregates in PostgreSQL
 */
export async function recalculateCourseRatingAggregates(courseId: number): Promise<void> {
  const supabase = createAdminClient()

  // Fetch all published reviews for course
  const { data: reviews } = await supabase
    .from('reviews')
    .select('rating')
    .eq('entity_type', 'courses')
    .eq('entity_id', courseId)
    .eq('status', 'published')

  const total = reviews?.length || 0
  const starCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let sum = 0

  if (reviews && reviews.length > 0) {
    for (const r of reviews) {
      sum += r.rating
      if (starCounts[r.rating] !== undefined) {
        starCounts[r.rating]++
      }
    }
  }

  const avg = total > 0 ? Number((sum / total).toFixed(2)) : 0.0

  // Upsert into course_rating_aggregates
  await supabase
    .from('course_rating_aggregates')
    .upsert({
      course_id: courseId,
      total_reviews: total,
      average_rating: avg,
      star_1_count: starCounts[1],
      star_2_count: starCounts[2],
      star_3_count: starCounts[3],
      star_4_count: starCounts[4],
      star_5_count: starCounts[5],
      last_recalculated_at: new Date().toISOString(),
    } as Database['public']['Tables']['course_rating_aggregates']['Insert'], { onConflict: 'course_id' })

  // Sync to marketplace_listings
  await supabase
    .from('marketplace_listings')
    .update({
      rating_avg: total > 0 ? avg : null,
      rating_count: total,
    } as Database['public']['Tables']['marketplace_listings']['Update'])
    .eq('course_id', courseId)
}
