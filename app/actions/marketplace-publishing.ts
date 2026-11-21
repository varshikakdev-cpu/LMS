'use server'

import {
  submitCourseForMarketplace,
  withdrawMarketplaceListing,
  moderateMarketplaceListing,
  claimMarketplaceReview,
  type SubmitMarketplaceInput,
  type ModerationInput,
} from '@/lib/marketplace/listing-management'
import type { MarketplaceListing } from '@/lib/marketplace/types'

export async function submitCourseForMarketplaceAction(
  params: SubmitMarketplaceInput
): Promise<{ success: boolean; listing?: MarketplaceListing; error?: string; missingChecklistItems?: string[] }> {
  return submitCourseForMarketplace(params)
}

export async function withdrawMarketplaceListingAction(
  courseId: number,
  tenantId: string,
  userId?: string
): Promise<{ success: boolean; error?: string }> {
  return withdrawMarketplaceListing(courseId, tenantId, userId)
}

export async function moderateMarketplaceListingAction(
  params: ModerationInput
): Promise<{ success: boolean; error?: string }> {
  return moderateMarketplaceListing(params)
}

export async function claimMarketplaceReviewAction(
  listingId: string,
  moderatorId: string
): Promise<{ success: boolean; error?: string }> {
  return claimMarketplaceReview(listingId, moderatorId)
}
