/**
 * Marketplace In-App Notification Dispatcher
 * Milestone 4 Slice 4.2
 */

import { createAdminClient } from '@/lib/supabase/admin'

export type MarketplaceNotificationEvent =
  | 'submission_received'
  | 'under_review'
  | 'approved'
  | 'changes_requested'
  | 'rejected'
  | 'suspended'
  | 'reinstated'

interface SendNotificationParams {
  event: MarketplaceNotificationEvent
  recipientUserIds: string[]
  courseTitle: string
  courseId: number
  notes?: string | null
  tenantId: string
}

const EVENT_TITLES: Record<MarketplaceNotificationEvent, string> = {
  submission_received: 'Course Submitted to Marketplace',
  under_review: 'Marketplace Review in Progress',
  approved: 'Course Approved for Public Marketplace',
  changes_requested: 'Changes Requested for Marketplace Listing',
  rejected: 'Marketplace Submission Rejected',
  suspended: 'Marketplace Listing Suspended',
  reinstated: 'Marketplace Listing Reinstated',
}

export async function sendMarketplaceNotification(params: SendNotificationParams): Promise<boolean> {
  const { event, recipientUserIds, courseTitle, courseId, notes, tenantId } = params
  if (!recipientUserIds || recipientUserIds.length === 0) return false

  const admin = createAdminClient()
  const title = EVENT_TITLES[event] || 'Marketplace Notification'
  
  let content = ''
  switch (event) {
    case 'submission_received':
      content = `Your course "${courseTitle}" has been submitted for editorial review on the global marketplace.`
      break
    case 'under_review':
      content = `A platform moderator has claimed your course "${courseTitle}" and review is currently in progress.`
      break
    case 'approved':
      content = `Congratulations! "${courseTitle}" has been approved and is now live on the global MAKT marketplace.`
      break
    case 'changes_requested':
      content = `The moderator requested changes for "${courseTitle}". Feedback: ${notes || 'Please review notes in your publishing dashboard.'}`
      break
    case 'rejected':
      content = `Your marketplace submission for "${courseTitle}" was not approved. Reason: ${notes || 'Unspecified.'}`
      break
    case 'suspended':
      content = `Your listing for "${courseTitle}" has been suspended from the public marketplace. Reason: ${notes || 'Under review.'}`
      break
    case 'reinstated':
      content = `Your listing for "${courseTitle}" has been reinstated and is once again discoverable on the marketplace.`
      break
  }

  try {
    // Insert into notifications
    const { data: notif, error } = await admin
      .from('notifications')
      .insert({
        title,
        content,
        notification_type: event === 'approved' ? 'success' : event === 'changes_requested' ? 'warning' : 'info',
        priority: event === 'approved' || event === 'changes_requested' ? 'high' : 'normal',
        target_type: 'user',
        target_user_ids: recipientUserIds,
        target_course_id: courseId,
        metadata: {
          marketplace_event: event,
          course_id: courseId,
          notes: notes ?? null,
          tenant_id: tenantId,
          link: `/dashboard/teacher/courses/${courseId}/marketplace`,
        },
        status: 'sent',
      })
      .select('id')
      .single()

    if (error || !notif) {
      console.warn('Failed to insert marketplace notification:', error)
      return false
    }

    // Insert user_notifications mapping rows for each recipient
    const userRows = recipientUserIds.map(uid => ({
      notification_id: notif.id,
      user_id: uid,
      is_read: false,
    }))

    await admin.from('user_notifications').insert(userRows)
    return true
  } catch (err) {
    console.warn('Error dispatching marketplace notification:', err)
    return false
  }
}
