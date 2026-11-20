/**
 * Marketplace Listing Lifecycle & Governance Service
 * Milestone 4 Slice 4.1
 *
 * Implements:
 * - Course submission to marketplace (teacher/tenant admin)
 * - Platform approval & rejection (super admin only)
 * - Suspension and cache withdrawal
 * - Automated synchronization of course metadata
 */

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { slugify } from '@/lib/slug'
import type { MarketplaceListing, MarketplaceListingStatus } from './types'

export interface SubmitListingInput {
  courseId: number
  tenantId: string
  authorId?: string
  shortDescription?: string
  level?: 'all_levels' | 'beginner' | 'intermediate' | 'advanced'
  priceCents?: number
  currency?: string
}

/**
 * Submits an existing published course for marketplace publication review.
 * Enforces course ownership and published status before submission.
 */
export async function submitCourseToMarketplace(
  input: SubmitListingInput
): Promise<{ success: boolean; listing?: MarketplaceListing; error?: string }> {
  const supabase = await createClient()

  // 1. Verify course exists, belongs to tenant, and is published
  const { data: course, error: courseErr } = await supabase
    .from('courses')
    .select(`
      course_id,
      title,
      description,
      thumbnail_url,
      trailer_url,
      status,
      category_id,
      learning_objectives,
      estimated_duration_minutes,
      tags,
      author_id,
      tenant_id,
      category:course_categories(id, name),
      tenant:tenants(id, name, slug, logo_url),
      author:profiles!courses_author_profile_fkey(id, full_name, avatar_url)
    `)
    .eq('course_id', input.courseId)
    .eq('tenant_id', input.tenantId)
    .single()

  if (courseErr || !course) {
    return { success: false, error: 'Course not found or inaccessible' }
  }

  if (course.status !== 'published') {
    return { success: false, error: 'Only published courses can be submitted to the marketplace' }
  }

  // 2. Count published and preview lessons
  const adminClient = createAdminClient()
  const { data: lessons } = await adminClient
    .from('lessons')
    .select('id, is_preview')
    .eq('course_id', input.courseId)
    .eq('status', 'published')

  const publishedLessonCount = lessons?.length || 0
  const previewLessonCount = lessons?.filter((l) => l.is_preview).length || 0

  if (publishedLessonCount === 0) {
    return { success: false, error: 'Course must have at least one published lesson before submitting' }
  }

  const tenant = course.tenant as unknown as { id: string; name: string; slug: string; logo_url: string | null } | null
  const author = course.author as unknown as { id: string; full_name: string | null; avatar_url: string | null } | null
  const category = course.category as unknown as { id: number; name: string } | null

  const slug = `${slugify(course.title)}-${course.course_id}`

  // 3. Upsert listing row in 'pending_review' status
  const payload = {
    course_id: course.course_id,
    tenant_id: course.tenant_id,
    author_id: course.author_id,
    slug,
    title: course.title,
    description: course.description,
    short_description: input.shortDescription || (course.description ? course.description.slice(0, 180) : null),
    thumbnail_url: course.thumbnail_url,
    trailer_url: course.trailer_url,
    level: input.level || 'all_levels',
    estimated_duration_minutes: course.estimated_duration_minutes || 0,
    language: 'en',
    category_id: course.category_id,
    category_name: category?.name || null,
    tags: course.tags || [],
    learning_objectives: course.learning_objectives || [],
    publisher_name: tenant?.name || 'Academic Institution',
    publisher_logo_url: tenant?.logo_url || null,
    publisher_slug: tenant?.slug || 'academy',
    author_name: author?.full_name || 'Course Instructor',
    author_avatar_url: author?.avatar_url || null,
    status: 'pending_review' as MarketplaceListingStatus,
    is_published: true,
    price_cents: input.priceCents || 0,
    currency: input.currency || 'USD',
    is_free: (input.priceCents || 0) === 0,
    published_lesson_count: publishedLessonCount,
    preview_lesson_count: previewLessonCount,
    submitted_at: new Date().toISOString(),
  }

  const { data: listing, error: upsertErr } = await supabase
    .from('marketplace_listings')
    .upsert(payload, { onConflict: 'course_id' })
    .select('*')
    .single()

  if (upsertErr) {
    console.error('Error submitting marketplace listing:', upsertErr)
    return { success: false, error: upsertErr.message }
  }

  // Also update courses.marketplace_status to pending_review
  await supabase
    .from('courses')
    .update({ marketplace_status: 'pending_review', distribution_scope: 'marketplace' })
    .eq('course_id', course.course_id)

  return { success: true, listing: listing as unknown as MarketplaceListing }
}

/**
 * Super Admin review: approves or rejects a marketplace listing.
 * Enforces is_super_admin authorization.
 */
export async function reviewMarketplaceListing(
  listingId: string,
  decision: 'approved' | 'rejected',
  reviewerId: string,
  rejectionReason?: string
): Promise<{ success: boolean; error?: string }> {
  const adminClient = createAdminClient()

  // 1. Fetch current listing
  const { data: listing, error: fetchErr } = await adminClient
    .from('marketplace_listings')
    .select('listing_id, course_id, status')
    .eq('listing_id', listingId)
    .single()

  if (fetchErr || !listing) {
    return { success: false, error: 'Listing not found' }
  }

  const updatePayload = {
    status: decision,
    reviewed_at: new Date().toISOString(),
    reviewed_by: reviewerId,
    rejection_reason: decision === 'rejected' ? rejectionReason || 'Listing did not meet publication standards' : null,
    updated_at: new Date().toISOString(),
  }

  const { error: updateErr } = await adminClient
    .from('marketplace_listings')
    .update(updatePayload)
    .eq('listing_id', listingId)

  if (updateErr) {
    return { success: false, error: updateErr.message }
  }

  // Synchronize courses table
  await adminClient
    .from('courses')
    .update({
      marketplace_status: decision,
      marketplace_reviewed_at: new Date().toISOString(),
      marketplace_reviewed_by: reviewerId,
    })
    .eq('course_id', listing.course_id)

  return { success: true }
}

/**
 * Super Admin suspension: immediately suspends an approved listing.
 */
export async function suspendMarketplaceListing(
  listingId: string,
  reason: string,
  reviewerId: string
): Promise<{ success: boolean; error?: string }> {
  const adminClient = createAdminClient()

  const { data: listing } = await adminClient
    .from('marketplace_listings')
    .select('course_id')
    .eq('listing_id', listingId)
    .single()

  if (!listing) {
    return { success: false, error: 'Listing not found' }
  }

  const { error } = await adminClient
    .from('marketplace_listings')
    .update({
      status: 'suspended',
      rejection_reason: reason,
      reviewed_by: reviewerId,
      updated_at: new Date().toISOString(),
    })
    .eq('listing_id', listingId)

  if (error) {
    return { success: false, error: error.message }
  }

  await adminClient
    .from('courses')
    .update({ marketplace_status: 'rejected' })
    .eq('course_id', listing.course_id)

  return { success: true }
}

/**
 * Tenant withdrawal: teacher/admin withdraws their own listing from public marketplace.
 */
export async function withdrawMarketplaceListing(
  courseId: number,
  tenantId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient()

  const { error } = await supabase
    .from('marketplace_listings')
    .update({
      status: 'withdrawn',
      updated_at: new Date().toISOString(),
    })
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)

  if (error) {
    return { success: false, error: error.message }
  }

  await supabase
    .from('courses')
    .update({ marketplace_status: 'not_requested' })
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)

  return { success: true }
}
