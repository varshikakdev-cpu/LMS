/**
 * Marketplace Publishing Governance & Super-Admin Moderation Service
 * Milestone 4 Slice 4.2
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'
import { slugify } from '@/lib/slug'
import { validateCourseMarketplaceQuality } from './quality-validator'
import { createReviewSnapshot } from './snapshots'
import { sendMarketplaceNotification } from './notifications'
import type {
  MarketplaceListing,
  MarketplaceListingStatus,
  MarketplaceReviewSnapshot,
  MarketplaceModerationAuditLog,
  ModerationAction,
  SnapshotDecision,
} from './types'

export interface SubmitMarketplaceInput {
  courseId: number
  tenantId: string
  authorId: string
  shortDescription?: string
  level?: 'all_levels' | 'beginner' | 'intermediate' | 'advanced'
  priceCents?: number
  currency?: string
}

export interface ModerationInput {
  listingId: string
  action: ModerationAction
  superAdminId: string
  notes?: string | null
  expectedVersion?: number
  allowSelfReview?: boolean
}

/**
 * Retrieves the marketplace listing for a given course within a tenant.
 */
export async function getCourseMarketplaceListing(
  courseId: number,
  tenantId: string
): Promise<MarketplaceListing | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('marketplace_listings')
    .select('*')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (error || !data) return null
  return data as unknown as MarketplaceListing
}

/**
 * Submits an existing course for marketplace editorial review.
 * Runs quality validation and creates an immutable snapshot.
 */
export async function submitCourseForMarketplace(
  input: SubmitMarketplaceInput
): Promise<{ success: boolean; listing?: MarketplaceListing; error?: string; missingChecklistItems?: string[] }> {
  const admin = createAdminClient()

  // 1. Run quality checklist validation
  const checklist = await validateCourseMarketplaceQuality(input.courseId, input.tenantId)
  if (!checklist.allRequiredPassed) {
    const missing = checklist.items.filter(i => i.required && !i.passed).map(i => i.label)
    return {
      success: false,
      error: `Course did not meet required publication checklist: ${missing.join(', ')}`,
      missingChecklistItems: missing,
    }
  }

  // 2. Fetch course with category, tenant, and author profile
  const { data: course, error: courseErr } = await admin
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
    return { success: false, error: 'Course not found or inaccessible.' }
  }

  // 3. Count published and preview lessons
  const { data: lessons } = await admin
    .from('lessons')
    .select('id, is_preview')
    .eq('course_id', input.courseId)
    .eq('status', 'published')

  const publishedLessonCount = lessons?.length || 0
  const previewLessonCount = lessons?.filter(l => l.is_preview).length || 0

  const tenant = course.tenant as unknown as { id: string; name: string; slug: string; logo_url: string | null } | null
  const author = course.author as unknown as { id: string; full_name: string | null; avatar_url: string | null } | null
  const category = course.category as unknown as { id: number; name: string } | null
  const slug = `${slugify(course.title)}-${course.course_id}`

  // 4. Fetch existing listing to preserve versions and previous approvals
  const existingListing = await getCourseMarketplaceListing(input.courseId, input.tenantId)
  const isNew = !existingListing
  const nextVersion = (existingListing?.version ?? 0) + 1

  const payload = {
    course_id: course.course_id,
    tenant_id: course.tenant_id,
    author_id: input.authorId || course.author_id,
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
    status: 'submitted' as MarketplaceListingStatus,
    is_published: false, // Remains unpublished until approved
    price_cents: input.priceCents || 0,
    currency: input.currency || 'USD',
    is_free: (input.priceCents || 0) === 0,
    published_lesson_count: publishedLessonCount,
    preview_lesson_count: previewLessonCount,
    quality_score: checklist.score / 100,
    version: nextVersion,
    submitted_version: nextVersion,
    submitted_at: new Date().toISOString(),
  }

  const { data: listing, error: upsertErr } = await admin
    .from('marketplace_listings')
    .upsert(payload, { onConflict: 'course_id' })
    .select('*')
    .single()

  if (upsertErr || !listing) {
    return { success: false, error: upsertErr?.message || 'Failed to submit listing.' }
  }

  const typedListing = listing as unknown as MarketplaceListing

  // 5. Update course distribution scope and status
  await admin
    .from('courses')
    .update({
      distribution_scope: 'marketplace_global',
      marketplace_status: 'submitted',
    })
    .eq('course_id', course.course_id)

  // 6. Create immutable review snapshot
  await createReviewSnapshot({
    listing: typedListing,
    decision: 'submitted',
    decisionNotes: 'Course submitted for marketplace review.',
    reviewedBy: null,
  })

  // 7. Write audit log
  await admin.from('marketplace_moderation_audit_log').insert({
    listing_id: typedListing.listing_id,
    course_id: typedListing.course_id,
    tenant_id: typedListing.tenant_id,
    action: isNew ? 'submit_initial' : 'submit_resubmission',
    previous_status: existingListing?.status || null,
    new_status: 'submitted',
    actor_id: input.authorId,
    actor_role: 'instructor',
    notes: 'Submitted for editorial review.',
  })

  // 8. Dispatch in-app notification
  await sendMarketplaceNotification({
    event: 'submission_received',
    recipientUserIds: [input.authorId],
    courseTitle: typedListing.title,
    courseId: typedListing.course_id,
    tenantId: typedListing.tenant_id,
  })

  return { success: true, listing: typedListing }
}

/**
 * Super-Admin claims a submitted listing for review.
 * Transitions status from 'submitted' to 'under_review'.
 */
export async function claimMarketplaceReview(
  listingId: string,
  superAdminId: string
): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient()

  // Verify super admin
  const isSuper = await isSuperAdmin()
  if (!isSuper) {
    return { success: false, error: 'Unauthorized: Only platform super-administrators can claim reviews.' }
  }

  const { data: listing, error: fetchErr } = await admin
    .from('marketplace_listings')
    .select('*')
    .eq('listing_id', listingId)
    .single()

  if (fetchErr || !listing) {
    return { success: false, error: 'Listing not found.' }
  }

  if (listing.status !== 'submitted' && listing.status !== 'pending_review') {
    return { success: false, error: `Cannot claim listing in '${listing.status}' status.` }
  }

  const nextVersion = (listing.version ?? 0) + 1

  const { error: updateErr } = await admin
    .from('marketplace_listings')
    .update({
      status: 'under_review',
      last_moderated_by: superAdminId,
      last_moderated_at: new Date().toISOString(),
      version: nextVersion,
      updated_at: new Date().toISOString(),
    })
    .eq('listing_id', listingId)

  if (updateErr) {
    return { success: false, error: updateErr.message }
  }

  // Record audit log
  await admin.from('marketplace_moderation_audit_log').insert({
    listing_id: listingId,
    course_id: listing.course_id,
    tenant_id: listing.tenant_id,
    action: 'claim_review',
    previous_status: listing.status,
    new_status: 'under_review',
    actor_id: superAdminId,
    actor_role: 'super_admin',
    notes: 'Review claimed by platform moderator.',
  })

  if (listing.author_id) {
    await sendMarketplaceNotification({
      event: 'under_review',
      recipientUserIds: [listing.author_id],
      courseTitle: listing.title,
      courseId: listing.course_id,
      tenantId: listing.tenant_id,
    })
  }

  return { success: true }
}

/**
 * Super-Admin moderation decision engine:
 * Supports: 'approve', 'request_changes', 'reject', 'suspend', 'reinstate'.
 * Enforces optimistic concurrency, separation of duties, and audit trail.
 */
export async function moderateMarketplaceListing(
  input: ModerationInput
): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient()

  // 1. Authorization: Platform super-admin only
  const isSuper = await isSuperAdmin()
  if (!isSuper) {
    return { success: false, error: 'Unauthorized: Only platform super-administrators can moderate marketplace listings.' }
  }

  // 2. Fetch current listing
  const { data: listing, error: fetchErr } = await admin
    .from('marketplace_listings')
    .select('*')
    .eq('listing_id', input.listingId)
    .single()

  if (fetchErr || !listing) {
    return { success: false, error: 'Listing not found.' }
  }

  // 3. Optimistic concurrency check
  if (input.expectedVersion !== undefined && listing.version !== input.expectedVersion) {
    return {
      success: false,
      error: `STALE_REVISION_ERROR: Listing was modified by another operator (expected v${input.expectedVersion}, got v${listing.version}). Please refresh and retry.`,
    }
  }

  // 3b. Notes validation for feedback-bearing actions
  if (['request_changes', 'reject', 'suspend'].includes(input.action) && (!input.notes || !input.notes.trim())) {
    return { success: false, error: 'Editorial notes are required for this moderation action.' }
  }

  // 4. Submitter != Reviewer separation
  if (input.action === 'approve' && listing.author_id && listing.author_id === input.superAdminId) {
    if (!input.allowSelfReview) {
      return {
        success: false,
        error: 'Separation of duties violation: You cannot approve your own authored course without explicit audit confirmation.',
      }
    }
  }

  // 5. Determine new status and payload
  let newStatus: MarketplaceListingStatus
  let isPublished = false
  let snapshotDecision: SnapshotDecision

  switch (input.action) {
    case 'approve':
      newStatus = 'approved'
      isPublished = true
      snapshotDecision = 'approved'
      break
    case 'request_changes':
      newStatus = 'changes_requested'
      isPublished = false
      snapshotDecision = 'changes_requested'
      break
    case 'reject':
      newStatus = 'rejected'
      isPublished = false
      snapshotDecision = 'rejected'
      break
    case 'suspend':
      newStatus = 'suspended'
      isPublished = false
      snapshotDecision = 'suspended'
      break
    case 'reinstate':
      newStatus = 'approved'
      isPublished = true
      snapshotDecision = 'reinstated'
      break
    default:
      return { success: false, error: `Invalid moderation action: ${input.action}` }
  }

  const nextVersion = (listing.version ?? 0) + 1
  const auditNote = input.notes || `Listing status transitioned to ${newStatus}.`

  // Format notes to include override tag if self-review was authorized
  const moderatorNotes = input.allowSelfReview
    ? `[SELF_REVIEW_AUTHORIZED] ${auditNote}`
    : auditNote

  const updatePayload: Record<string, unknown> = {
    status: newStatus,
    is_published: isPublished,
    moderator_notes: moderatorNotes,
    last_moderated_by: input.superAdminId,
    last_moderated_at: new Date().toISOString(),
    version: nextVersion,
    updated_at: new Date().toISOString(),
  }

  if (input.action === 'approve') {
    updatePayload.approved_version = nextVersion
    updatePayload.reviewed_at = new Date().toISOString()
    updatePayload.reviewed_by = input.superAdminId
    updatePayload.rejection_reason = null
  } else if (input.action === 'reject') {
    updatePayload.rejection_reason = input.notes || 'Listing did not meet marketplace quality standards.'
  }

  // 6. Execute listing update
  const { error: updateErr } = await admin
    .from('marketplace_listings')
    .update(updatePayload)
    .eq('listing_id', input.listingId)

  if (updateErr) {
    return { success: false, error: updateErr.message }
  }

  const updatedListing = { ...listing, ...updatePayload } as unknown as MarketplaceListing

  // 7. Synchronize courses table
  await admin
    .from('courses')
    .update({
      marketplace_status: newStatus,
    })
    .eq('course_id', listing.course_id)

  // 8. Create immutable review snapshot
  await createReviewSnapshot({
    listing: updatedListing,
    decision: snapshotDecision,
    decisionNotes: moderatorNotes,
    reviewedBy: input.superAdminId,
  })

  // 9. Append audit log
  await admin.from('marketplace_moderation_audit_log').insert({
    listing_id: input.listingId,
    course_id: listing.course_id,
    tenant_id: listing.tenant_id,
    action: `moderate_${input.action}`,
    previous_status: listing.status,
    new_status: newStatus,
    actor_id: input.superAdminId,
    actor_role: 'super_admin',
    notes: moderatorNotes,
    metadata: {
      action: input.action,
      version: nextVersion,
      allow_self_review: Boolean(input.allowSelfReview),
    },
  })

  // 10. Dispatch in-app notification
  if (listing.author_id) {
    const notifEventMap: Record<ModerationAction, 'approved' | 'changes_requested' | 'rejected' | 'suspended' | 'reinstated' | null> = {
      approve: 'approved',
      request_changes: 'changes_requested',
      reject: 'rejected',
      suspend: 'suspended',
      reinstate: 'reinstated',
      claim_review: null,
    }
    const notifEvent = notifEventMap[input.action]
    if (notifEvent) {
      await sendMarketplaceNotification({
        event: notifEvent,
        recipientUserIds: [listing.author_id],
        courseTitle: listing.title,
        courseId: listing.course_id,
        notes: input.notes,
        tenantId: listing.tenant_id,
      })
    }
  }

  return { success: true }
}

/**
 * Tenant instructor or administrator withdraws a listing from the marketplace.
 */
export async function withdrawMarketplaceListing(
  courseId: number,
  tenantId: string,
  userId?: string
): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient()

  const { data: listing, error: fetchErr } = await admin
    .from('marketplace_listings')
    .select('*')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .single()

  if (fetchErr || !listing) {
    return { success: false, error: 'Marketplace listing not found.' }
  }

  const nextVersion = (listing.version ?? 0) + 1

  const { error: updateErr } = await admin
    .from('marketplace_listings')
    .update({
      status: 'withdrawn',
      is_published: false,
      version: nextVersion,
      updated_at: new Date().toISOString(),
    })
    .eq('listing_id', listing.listing_id)

  if (updateErr) {
    return { success: false, error: updateErr.message }
  }

  await admin
    .from('courses')
    .update({ marketplace_status: 'withdrawn' })
    .eq('course_id', courseId)

  // Record snapshot and audit log
  await createReviewSnapshot({
    listing: { ...listing, status: 'withdrawn', is_published: false, version: nextVersion } as unknown as MarketplaceListing,
    decision: 'withdrawn',
    decisionNotes: 'Listing withdrawn by tenant author.',
    reviewedBy: userId,
  })

  await admin.from('marketplace_moderation_audit_log').insert({
    listing_id: listing.listing_id,
    course_id: courseId,
    tenant_id: tenantId,
    action: 'withdraw_listing',
    previous_status: listing.status,
    new_status: 'withdrawn',
    actor_id: userId,
    actor_role: 'instructor',
    notes: 'Listing withdrawn by publisher.',
  })

  return { success: true }
}

/**
 * Fetches historical review snapshots for a listing.
 */
export async function getMarketplaceSnapshots(
  listingId: string
): Promise<MarketplaceReviewSnapshot[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('marketplace_review_snapshots')
    .select('*')
    .eq('listing_id', listingId)
    .order('revision_number', { ascending: false })

  if (error || !data) return []
  return data as unknown as MarketplaceReviewSnapshot[]
}

/**
 * Fetches audit log events for a listing.
 */
export async function getMarketplaceAuditLogs(
  listingId: string
): Promise<MarketplaceModerationAuditLog[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('marketplace_moderation_audit_log')
    .select('*')
    .eq('listing_id', listingId)
    .order('created_at', { ascending: false })

  if (error || !data) return []
  return data as unknown as MarketplaceModerationAuditLog[]
}

/**
 * Queries the Super-Admin Moderation Queue with filters.
 */
export async function getSuperAdminModerationQueue(filters?: {
  status?: MarketplaceListingStatus | 'pending_all' | 'all'
  search?: string
  tenantId?: string
}): Promise<{
  listings: MarketplaceListing[]
  counts: {
    pending: number
    under_review: number
    changes_requested: number
    approved: number
    suspended: number
    rejected: number
  }
}> {
  const admin = createAdminClient()

  // 1. Fetch counts across all statuses
  const { data: allListings } = await admin
    .from('marketplace_listings')
    .select('status')

  const counts = {
    pending: 0,
    under_review: 0,
    changes_requested: 0,
    approved: 0,
    suspended: 0,
    rejected: 0,
  }

  if (allListings) {
    for (const item of allListings) {
      if (item.status === 'submitted' || item.status === 'pending_review') counts.pending++
      else if (item.status === 'under_review') counts.under_review++
      else if (item.status === 'changes_requested') counts.changes_requested++
      else if (item.status === 'approved') counts.approved++
      else if (item.status === 'suspended') counts.suspended++
      else if (item.status === 'rejected') counts.rejected++
    }
  }

  // 2. Build filtered query
  let query = admin
    .from('marketplace_listings')
    .select('*')
    .order('updated_at', { ascending: false })

  if (filters?.status) {
    if (filters.status === 'pending_all') {
      query = query.in('status', ['submitted', 'pending_review', 'under_review'])
    } else if (filters.status !== 'all') {
      query = query.eq('status', filters.status)
    }
  }

  if (filters?.search && filters.search.trim()) {
    const clean = filters.search.trim().replace(/[%_\\]/g, '\\$&')
    query = query.or(`title.ilike.%${clean}%,publisher_name.ilike.%${clean}%,author_name.ilike.%${clean}%`)
  }

  if (filters?.tenantId) {
    query = query.eq('tenant_id', filters.tenantId)
  }

  const { data, error } = await query

  if (error || !data) {
    return { listings: [], counts }
  }

  return {
    listings: data as unknown as MarketplaceListing[],
    counts,
  }
}

// Backwards-compatible aliases for Slice 4.1 interfaces
export const submitCourseToMarketplace = submitCourseForMarketplace

export async function reviewMarketplaceListing(
  listingId: string,
  decision: 'approved' | 'rejected',
  reviewerId: string,
  rejectionReason?: string
): Promise<{ success: boolean; error?: string }> {
  return moderateMarketplaceListing({
    listingId,
    action: decision === 'approved' ? 'approve' : 'reject',
    superAdminId: reviewerId,
    notes: rejectionReason,
  })
}

export async function suspendMarketplaceListing(
  listingId: string,
  reason: string,
  reviewerId: string
): Promise<{ success: boolean; error?: string }> {
  return moderateMarketplaceListing({
    listingId,
    action: 'suspend',
    superAdminId: reviewerId,
    notes: reason,
  })
}
