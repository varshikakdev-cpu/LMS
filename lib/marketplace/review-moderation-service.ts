/**
 * Marketplace Review Moderation Service
 * Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
 *
 * Implements audited platform moderation workflows, anti-manipulation safeguards,
 * honest negative review preservation, and authoritative aggregate synchronization.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/lib/database.types'
import { recalculateCourseRatingAggregates } from './review-service'
import type { ModerateReviewParams, ReviewModerationAction, ReviewStatus } from './types'

// Forbidden moderation justifications that attempt to censor legitimate critical feedback
const PROHIBITED_NEGATIVE_CENSORSHIP_PATTERNS = [
  /low rating/i,
  /negative review/i,
  /bad score/i,
  /hurts (sales|reputation|conversion)/i,
  /disagree with opinion/i,
  /critical review/i,
  /1 star/i,
  /one star/i,
  /2 star/i,
  /two star/i,
]

// Allowed valid policy violation keywords
const VALID_POLICY_REASONS = [
  'spam',
  'harassment',
  'offensive',
  'hate_speech',
  'doxxing',
  'illegal',
  'fake_review',
  'off_topic',
  'personal_attack',
  'commercial_solicitation',
]

/**
 * Validates whether a moderation justification is based on a neutral, documented policy
 */
export function validateModerationPolicy(
  rating: number,
  action: ReviewModerationAction,
  reason: string
): { valid: boolean; error?: string } {
  const trimmedReason = reason.trim()
  if (!trimmedReason || trimmedReason.length < 5) {
    return {
      valid: false,
      error: 'A detailed moderation justification of at least 5 characters is required.',
    }
  }

  // When suppressing or removing low ratings (1-star or 2-star), ensure it's not due to rating censorship
  if ((action === 'hide' || action === 'remove') && rating <= 2) {
    for (const pattern of PROHIBITED_NEGATIVE_CENSORSHIP_PATTERNS) {
      if (pattern.test(trimmedReason)) {
        return {
          valid: false,
          error:
            'Anti-censorship policy violation: Reviews cannot be hidden or removed solely because of negative feedback or low ratings. Only documented policy violations (spam, harassment, abuse) are permitted.',
        }
      }
    }

    const hasValidPolicy = VALID_POLICY_REASONS.some((p) =>
      trimmedReason.toLowerCase().includes(p.replace('_', ' ')) || trimmedReason.toLowerCase().includes(p)
    )

    if (!hasValidPolicy && trimmedReason.length < 15) {
      return {
        valid: false,
        error:
          'A specific documented policy violation (e.g. spam, harassment, hate speech, or off-topic content) must be cited when moderating negative reviews.',
      }
    }
  }

  return { valid: true }
}

/**
 * Executes a platform review moderation action with audit logging and aggregate synchronization
 */
export async function moderateReview(params: ModerateReviewParams): Promise<{
  success: boolean
  previousStatus?: ReviewStatus
  newStatus?: ReviewStatus
  error?: string
}> {
  const { reviewId, moderatorId, action, reason } = params

  const supabase = createAdminClient()

  // 1. Verify moderator privileges
  const { data: modUser, error: modErr } = await supabase
    .from('tenant_users')
    .select('role')
    .eq('user_id', moderatorId)
    .in('role', ['super_admin', 'platform_moderator', 'admin'])
    .maybeSingle()

  if (modErr || !modUser) {
    return {
      success: false,
      error: 'Unauthorized: Only platform administrators or moderators can perform review moderation.',
    }
  }

  // 2. Fetch the target review
  const { data: review, error: reviewErr } = await supabase
    .from('reviews')
    .select('*')
    .or(`id.eq.${reviewId},review_id.eq.${reviewId}`)
    .maybeSingle()

  if (reviewErr || !review) {
    return { success: false, error: 'Target review not found.' }
  }

  const currentStatus = review.status as ReviewStatus

  // 3. Validate policy neutrality (anti-censorship check)
  const policyCheck = validateModerationPolicy(review.rating, action, reason)
  if (!policyCheck.valid) {
    return { success: false, error: policyCheck.error }
  }

  // 4. Map action to new status
  let nextStatus: ReviewStatus = currentStatus
  switch (action) {
    case 'flag':
      nextStatus = 'flagged'
      break
    case 'hide':
      nextStatus = 'hidden'
      break
    case 'restore':
    case 'reinstate':
      nextStatus = 'published'
      break
    case 'remove':
      nextStatus = 'removed'
      break
    case 'dismiss_report':
      // Status remains unchanged or reverts from flagged to published if clean
      nextStatus = currentStatus === 'flagged' ? 'published' : currentStatus
      break
    default:
      return { success: false, error: `Invalid moderation action: ${action}` }
  }

  // 5. Update review record
  const targetId = Number(review.id ?? (review as { review_id?: number }).review_id)
  const now = new Date().toISOString()

  const { error: updateErr } = await supabase
    .from('reviews')
    .update({
      status: nextStatus,
      moderated_by: moderatorId,
      moderated_at: now,
      moderation_reason: reason.trim(),
    } as Database['public']['Tables']['reviews']['Update'])
    .or(`id.eq.${targetId},review_id.eq.${targetId}`)

  if (updateErr) {
    return { success: false, error: updateErr.message }
  }

  // 6. Record audit log
  await supabase.from('review_moderation_logs').insert({
    review_id: targetId,
    moderator_id: moderatorId,
    action,
    reason: reason.trim(),
    previous_status: currentStatus,
    new_status: nextStatus,
    created_at: now,
  } as Database['public']['Tables']['review_moderation_logs']['Insert'])

  // 7. If action was dismiss_report, update associated abuse reports
  if (action === 'dismiss_report') {
    await supabase
      .from('review_abuse_reports')
      .update({
        status: 'dismissed',
        moderator_id: moderatorId,
        moderator_notes: reason.trim(),
        resolved_at: now,
      } as Database['public']['Tables']['review_abuse_reports']['Update'])
      .eq('review_id', targetId)
      .eq('status', 'pending')
  } else if (action === 'hide' || action === 'remove') {
    await supabase
      .from('review_abuse_reports')
      .update({
        status: 'reviewed',
        moderator_id: moderatorId,
        moderator_notes: reason.trim(),
        resolved_at: now,
      } as Database['public']['Tables']['review_abuse_reports']['Update'])
      .eq('review_id', targetId)
      .eq('status', 'pending')
  }

  // 8. Authoritatively recalculate rating aggregates if visibility changed
  if (currentStatus !== nextStatus) {
    await recalculateCourseRatingAggregates(review.entity_id)
  }

  return {
    success: true,
    previousStatus: currentStatus,
    newStatus: nextStatus,
  }
}
