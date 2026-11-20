-- ============================================================================
-- Rollback for Migration: 20261123000000_marketplace_verified_reviews.down.sql
-- Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
-- ============================================================================

-- 1. Drop Triggers and Functions
DROP TRIGGER IF EXISTS trg_validate_review_submission ON public.reviews;
DROP FUNCTION IF EXISTS public.validate_review_submission_integrity();

DROP TRIGGER IF EXISTS trg_sync_review_aggregates ON public.reviews;
DROP FUNCTION IF EXISTS public.handle_review_aggregate_sync();
DROP FUNCTION IF EXISTS public.recalculate_course_rating_aggregates(bigint);

-- 2. Drop Policies
DROP POLICY IF EXISTS "Public can view course rating aggregates" ON public.course_rating_aggregates;
DROP POLICY IF EXISTS "Moderators can insert moderation logs" ON public.review_moderation_logs;
DROP POLICY IF EXISTS "Moderators can view moderation logs" ON public.review_moderation_logs;
DROP POLICY IF EXISTS "Moderators can update abuse reports" ON public.review_abuse_reports;
DROP POLICY IF EXISTS "Authenticated users can submit abuse reports" ON public.review_abuse_reports;
DROP POLICY IF EXISTS "Reporters can view own abuse reports" ON public.review_abuse_reports;
DROP POLICY IF EXISTS "Users can insert edit history for own reviews" ON public.review_edit_history;
DROP POLICY IF EXISTS "Users can view edit history of own reviews" ON public.review_edit_history;
DROP POLICY IF EXISTS "Users can update own reviews" ON public.reviews;
DROP POLICY IF EXISTS "Public can view published reviews" ON public.reviews;

-- 3. Drop New Tables
DROP TABLE IF EXISTS public.course_rating_aggregates;
DROP TABLE IF EXISTS public.review_moderation_logs;
DROP TABLE IF EXISTS public.review_abuse_reports;
DROP TABLE IF EXISTS public.review_edit_history;

-- 4. Revert Columns and Constraints from public.reviews
ALTER TABLE public.reviews
  DROP CONSTRAINT IF EXISTS reviews_status_check;

ALTER TABLE public.reviews
  DROP COLUMN IF EXISTS moderated_at,
  DROP COLUMN IF EXISTS moderated_by,
  DROP COLUMN IF EXISTS moderation_reason,
  DROP COLUMN IF EXISTS reported_count,
  DROP COLUMN IF EXISTS instructor_response_at,
  DROP COLUMN IF EXISTS instructor_response,
  DROP COLUMN IF EXISTS helpful_count,
  DROP COLUMN IF EXISTS order_id,
  DROP COLUMN IF EXISTS is_verified_purchase,
  DROP COLUMN IF EXISTS is_verified_enrollment,
  DROP COLUMN IF EXISTS status;

-- 5. Restore original baseline policy
CREATE POLICY "Anyone can view reviews"
  ON public.reviews FOR SELECT
  TO authenticated
  USING (true);
