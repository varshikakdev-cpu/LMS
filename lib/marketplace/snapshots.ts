/**
 * Marketplace Immutable Review Snapshot Engine
 * Milestone 4 Slice 4.2
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { MarketplaceListing, MarketplaceReviewSnapshot, SnapshotDecision } from './types'

export interface CreateSnapshotParams {
  listing: MarketplaceListing
  decision: SnapshotDecision
  decisionNotes?: string | null
  reviewedBy?: string | null
}

/**
 * Creates an immutable snapshot of the course curriculum, metadata, and pricing.
 */
export async function createReviewSnapshot(
  params: CreateSnapshotParams
): Promise<MarketplaceReviewSnapshot> {
  const admin = createAdminClient()
  const { listing, decision, decisionNotes, reviewedBy } = params

  // Fetch full modules and lessons for the curriculum summary
  const { data: modules } = await admin
    .from('course_modules')
    .select('id, title, sequence')
    .eq('course_id', listing.course_id)
    .order('sequence', { ascending: true })

  const { data: lessons } = await admin
    .from('lessons')
    .select('id, module_id, title, sequence, is_preview')
    .eq('course_id', listing.course_id)
    .eq('status', 'published')
    .order('sequence', { ascending: true })

  const moduleMap: Record<number, Array<{ id: number; title: string; is_preview: boolean }>> = {}
  const unassigned: Array<{ id: number; title: string; is_preview: boolean }> = []

  if (lessons) {
    for (const l of lessons) {
      const item = { id: l.id, title: l.title, is_preview: Boolean(l.is_preview) }
      if (l.module_id) {
        if (!moduleMap[l.module_id]) moduleMap[l.module_id] = []
        moduleMap[l.module_id].push(item)
      } else {
        unassigned.push(item)
      }
    }
  }

  const curriculumSummary = [
    ...(modules ?? []).map(m => ({
      module_id: m.id,
      module_title: m.title,
      lessons: moduleMap[m.id] || [],
    })),
    ...(unassigned.length > 0 ? [{ module_title: 'General Curriculum', lessons: unassigned }] : []),
  ]

  const snapshotData = {
    title: listing.title,
    short_description: listing.short_description,
    description: listing.description,
    thumbnail_url: listing.thumbnail_url,
    trailer_url: listing.trailer_url,
    level: listing.level,
    language: listing.language,
    category_id: listing.category_id,
    category_name: listing.category_name,
    tags: listing.tags ?? [],
    learning_objectives: listing.learning_objectives ?? [],
    price_cents: listing.price_cents,
    currency: listing.currency,
    is_free: listing.is_free,
    published_lesson_count: listing.published_lesson_count,
    preview_lesson_count: listing.preview_lesson_count,
    curriculum_summary: curriculumSummary,
  }

  // Get current max revision number for listing
  const { data: latestSnapshot } = await admin
    .from('marketplace_review_snapshots')
    .select('revision_number')
    .eq('listing_id', listing.listing_id)
    .order('revision_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  const nextRevision = (latestSnapshot?.revision_number ?? 0) + 1

  const { data, error } = await admin
    .from('marketplace_review_snapshots')
    .insert({
      listing_id: listing.listing_id,
      course_id: listing.course_id,
      tenant_id: listing.tenant_id,
      revision_number: nextRevision,
      snapshot_data: snapshotData as unknown as Record<string, unknown>,
      decision,
      decision_notes: decisionNotes ?? null,
      reviewed_by: reviewedBy ?? null,
      reviewed_at: decision !== 'submitted' ? new Date().toISOString() : null,
    })
    .select('*')
    .single()

  if (error || !data) {
    throw new Error(`Failed to create review snapshot: ${error?.message}`)
  }

  return data as unknown as MarketplaceReviewSnapshot
}

/**
 * Compares an approved snapshot with current listing draft to detect material changes.
 * Material changes (title, price, level, objectives, previews) trigger re-approval policy.
 */
export function detectMaterialEdits(
  approvedSnapshot: Record<string, unknown> | null,
  currentListing: MarketplaceListing
): { isMaterial: boolean; changedFields: string[] } {
  if (!approvedSnapshot) {
    return { isMaterial: false, changedFields: [] }
  }

  const changedFields: string[] = []

  // Check title
  if (approvedSnapshot.title && approvedSnapshot.title !== currentListing.title) {
    changedFields.push('title')
  }

  // Check pricing
  if (
    approvedSnapshot.price_cents !== undefined &&
    approvedSnapshot.price_cents !== currentListing.price_cents
  ) {
    changedFields.push('price_cents')
  }

  // Check level
  if (approvedSnapshot.level && approvedSnapshot.level !== currentListing.level) {
    changedFields.push('level')
  }

  // Check preview lessons count
  if (
    approvedSnapshot.preview_lesson_count !== undefined &&
    approvedSnapshot.preview_lesson_count !== currentListing.preview_lesson_count
  ) {
    changedFields.push('preview_lesson_count')
  }

  // Check learning objectives
  const approvedObjectives = (approvedSnapshot.learning_objectives as string[]) || []
  const currentObjectives = currentListing.learning_objectives || []
  if (
    approvedObjectives.length !== currentObjectives.length ||
    JSON.stringify(approvedObjectives) !== JSON.stringify(currentObjectives)
  ) {
    changedFields.push('learning_objectives')
  }

  return {
    isMaterial: changedFields.length > 0,
    changedFields,
  }
}
