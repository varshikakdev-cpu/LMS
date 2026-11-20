-- ============================================================================
-- Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
-- Migration: 20261123000000_marketplace_verified_reviews.sql
-- ============================================================================

-- 1. Extend existing public.reviews table with trust, moderation & verified evidence
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS is_verified_enrollment boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_verified_purchase boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.marketplace_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS helpful_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS instructor_response text,
  ADD COLUMN IF NOT EXISTS instructor_response_at timestamptz,
  ADD COLUMN IF NOT EXISTS reported_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS moderation_reason text,
  ADD COLUMN IF NOT EXISTS moderated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moderated_at timestamptz;

-- Add check constraint on status
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'reviews_status_check'
  ) THEN
    ALTER TABLE public.reviews
      ADD CONSTRAINT reviews_status_check
      CHECK (status IN ('pending', 'published', 'flagged', 'hidden', 'removed'));
  END IF;
END $$;

-- 2. Create review_edit_history table
CREATE TABLE IF NOT EXISTS public.review_edit_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id bigint NOT NULL REFERENCES public.reviews(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  previous_rating integer NOT NULL CHECK (previous_rating >= 1 AND previous_rating <= 5),
  previous_text text,
  new_rating integer NOT NULL CHECK (new_rating >= 1 AND new_rating <= 5),
  new_text text,
  edited_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_review_edit_history_review_id ON public.review_edit_history(review_id);
CREATE INDEX IF NOT EXISTS idx_review_edit_history_user_id ON public.review_edit_history(user_id);

-- 3. Create review_abuse_reports table
CREATE TABLE IF NOT EXISTS public.review_abuse_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id bigint NOT NULL REFERENCES public.reviews(id) ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('spam', 'offensive', 'fake', 'harassment', 'off_topic', 'other')),
  details text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'dismissed')),
  moderator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  moderator_notes text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at timestamptz,
  CONSTRAINT review_abuse_reports_unique_reporter UNIQUE (review_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS idx_review_abuse_reports_review_id ON public.review_abuse_reports(review_id);
CREATE INDEX IF NOT EXISTS idx_review_abuse_reports_status ON public.review_abuse_reports(status);

-- 4. Create review_moderation_logs table
CREATE TABLE IF NOT EXISTS public.review_moderation_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id bigint NOT NULL REFERENCES public.reviews(id) ON DELETE CASCADE,
  moderator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('flag', 'hide', 'restore', 'remove', 'dismiss_report', 'reinstate')),
  reason text NOT NULL,
  previous_status text,
  new_status text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_review_moderation_logs_review_id ON public.review_moderation_logs(review_id);
CREATE INDEX IF NOT EXISTS idx_review_moderation_logs_created_at ON public.review_moderation_logs(created_at DESC);

-- 5. Create course_rating_aggregates table
CREATE TABLE IF NOT EXISTS public.course_rating_aggregates (
  course_id bigint PRIMARY KEY REFERENCES public.courses(id) ON DELETE CASCADE,
  total_reviews integer NOT NULL DEFAULT 0 CHECK (total_reviews >= 0),
  average_rating numeric(3, 2) NOT NULL DEFAULT 0.00 CHECK (average_rating >= 0 AND average_rating <= 5),
  star_1_count integer NOT NULL DEFAULT 0 CHECK (star_1_count >= 0),
  star_2_count integer NOT NULL DEFAULT 0 CHECK (star_2_count >= 0),
  star_3_count integer NOT NULL DEFAULT 0 CHECK (star_3_count >= 0),
  star_4_count integer NOT NULL DEFAULT 0 CHECK (star_4_count >= 0),
  star_5_count integer NOT NULL DEFAULT 0 CHECK (star_5_count >= 0),
  last_recalculated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6. Server-Authoritative Function: recalculate_course_rating_aggregates
CREATE OR REPLACE FUNCTION public.recalculate_course_rating_aggregates(p_course_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total integer := 0;
  v_avg numeric(3, 2) := 0.00;
  v_star_1 integer := 0;
  v_star_2 integer := 0;
  v_star_3 integer := 0;
  v_star_4 integer := 0;
  v_star_5 integer := 0;
BEGIN
  -- Aggregate only published course reviews
  SELECT
    COUNT(*),
    COALESCE(ROUND(AVG(rating)::numeric, 2), 0.00),
    COUNT(*) FILTER (WHERE rating = 1),
    COUNT(*) FILTER (WHERE rating = 2),
    COUNT(*) FILTER (WHERE rating = 3),
    COUNT(*) FILTER (WHERE rating = 4),
    COUNT(*) FILTER (WHERE rating = 5)
  INTO
    v_total,
    v_avg,
    v_star_1,
    v_star_2,
    v_star_3,
    v_star_4,
    v_star_5
  FROM public.reviews
  WHERE entity_type = 'courses'
    AND entity_id = p_course_id
    AND status = 'published';

  -- Upsert into course_rating_aggregates
  INSERT INTO public.course_rating_aggregates (
    course_id,
    total_reviews,
    average_rating,
    star_1_count,
    star_2_count,
    star_3_count,
    star_4_count,
    star_5_count,
    last_recalculated_at
  ) VALUES (
    p_course_id,
    v_total,
    v_avg,
    v_star_1,
    v_star_2,
    v_star_3,
    v_star_4,
    v_star_5,
    CURRENT_TIMESTAMP
  )
  ON CONFLICT (course_id) DO UPDATE SET
    total_reviews = EXCLUDED.total_reviews,
    average_rating = EXCLUDED.average_rating,
    star_1_count = EXCLUDED.star_1_count,
    star_2_count = EXCLUDED.star_2_count,
    star_3_count = EXCLUDED.star_3_count,
    star_4_count = EXCLUDED.star_4_count,
    star_5_count = EXCLUDED.star_5_count,
    last_recalculated_at = CURRENT_TIMESTAMP;

  -- Synchronize marketplace_listings cache
  UPDATE public.marketplace_listings
  SET
    rating_avg = CASE WHEN v_total > 0 THEN v_avg ELSE NULL END,
    rating_count = v_total
  WHERE course_id = p_course_id;
END;
$$;

-- 7. Trigger to keep course rating aggregates updated automatically
CREATE OR REPLACE FUNCTION public.handle_review_aggregate_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.entity_type = 'courses' THEN
      PERFORM public.recalculate_course_rating_aggregates(OLD.entity_id);
    END IF;
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.entity_type = 'courses' AND OLD.entity_id <> NEW.entity_id THEN
      PERFORM public.recalculate_course_rating_aggregates(OLD.entity_id);
    END IF;
    IF NEW.entity_type = 'courses' THEN
      PERFORM public.recalculate_course_rating_aggregates(NEW.entity_id);
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'INSERT' THEN
    IF NEW.entity_type = 'courses' THEN
      PERFORM public.recalculate_course_rating_aggregates(NEW.entity_id);
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_review_aggregates ON public.reviews;
CREATE TRIGGER trg_sync_review_aggregates
  AFTER INSERT OR UPDATE OF rating, status, entity_id, entity_type OR DELETE
  ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_review_aggregate_sync();

-- 8. Anti-Fraud & Conflict-of-Interest Validation Trigger
CREATE OR REPLACE FUNCTION public.validate_review_submission_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course_author_id uuid;
  v_course_tenant_id uuid;
  v_has_active_enrollment boolean := false;
  v_has_active_entitlement boolean := false;
  v_is_real_purchase boolean := false;
  v_order_id uuid;
BEGIN
  -- Only enforce course-level eligibility on courses
  IF NEW.entity_type = 'courses' THEN
    -- Fetch course author and tenant
    SELECT author_id, tenant_id INTO v_course_author_id, v_course_tenant_id
    FROM public.courses
    WHERE id = NEW.entity_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid course: Course ID % does not exist.', NEW.entity_id;
    END IF;

    -- Conflict of Interest Rule 1: Course author cannot review their own course
    IF NEW.user_id = v_course_author_id THEN
      RAISE EXCEPTION 'Conflict of interest: Course instructor/author cannot review their own course.';
    END IF;

    -- Conflict of Interest Rule 2: Institution admins / teachers cannot review school courses
    IF EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_id = v_course_tenant_id
        AND user_id = NEW.user_id
        AND role IN ('admin', 'owner', 'teacher', 'instructor')
    ) THEN
      RAISE EXCEPTION 'Conflict of interest: Institutional staff and instructors cannot review courses from their own school.';
    END IF;

    -- Eligibility Rule: Must have active enrollment or active entitlement
    SELECT EXISTS (
      SELECT 1 FROM public.enrollments
      WHERE course_id = NEW.entity_id
        AND user_id = NEW.user_id
        AND status = 'active'
    ) INTO v_has_active_enrollment;

    SELECT EXISTS (
      SELECT 1 FROM public.entitlements
      WHERE course_id = NEW.entity_id
        AND user_id = NEW.user_id
        AND status = 'active'
    ) INTO v_has_active_entitlement;

    IF NOT v_has_active_enrollment AND NOT v_has_active_entitlement THEN
      RAISE EXCEPTION 'Review eligibility violation: User has no active enrollment or entitlement for this course.';
    END IF;

    -- Determine verified purchase vs verified enrollment
    -- Verified Purchase requires a real non-simulated order in marketplace_orders
    SELECT o.id INTO v_order_id
    FROM public.marketplace_orders o
    JOIN public.marketplace_order_items oi ON oi.order_id = o.id
    WHERE o.buyer_id = NEW.user_id
      AND oi.course_id = NEW.entity_id
      AND o.status = 'completed'
      AND o.payment_method <> 'simulated'
    ORDER BY o.created_at DESC
    LIMIT 1;

    NEW.is_verified_enrollment := true;
    IF v_order_id IS NOT NULL THEN
      NEW.is_verified_purchase := true;
      NEW.order_id := v_order_id;
    ELSE
      NEW.is_verified_purchase := false;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_review_submission ON public.reviews;
CREATE TRIGGER trg_validate_review_submission
  BEFORE INSERT ON public.reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_review_submission_integrity();

-- 9. Row Level Security Policies

-- Enable RLS across all review tables
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_edit_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_abuse_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_moderation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_rating_aggregates ENABLE ROW LEVEL SECURITY;

-- 9.1 public.reviews Policies
DROP POLICY IF EXISTS "Anyone can view reviews" ON public.reviews;
DROP POLICY IF EXISTS "Public can view published reviews" ON public.reviews;
CREATE POLICY "Public can view published reviews"
  ON public.reviews FOR SELECT
  USING (
    status = 'published'
    OR (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    OR EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid() AND role IN ('super_admin', 'platform_moderator')
    )
  );

DROP POLICY IF EXISTS "Users can update own reviews" ON public.reviews;
CREATE POLICY "Users can update own reviews"
  ON public.reviews FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id AND status <> 'removed')
  WITH CHECK (auth.uid() = user_id);

-- 9.2 public.review_edit_history Policies
CREATE POLICY "Users can view edit history of own reviews"
  ON public.review_edit_history FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid() AND role IN ('super_admin', 'platform_moderator')
    )
  );

CREATE POLICY "Users can insert edit history for own reviews"
  ON public.review_edit_history FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- 9.3 public.review_abuse_reports Policies
CREATE POLICY "Reporters can view own abuse reports"
  ON public.review_abuse_reports FOR SELECT
  TO authenticated
  USING (
    auth.uid() = reporter_id
    OR EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid() AND role IN ('super_admin', 'platform_moderator')
    )
  );

CREATE POLICY "Authenticated users can submit abuse reports"
  ON public.review_abuse_reports FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

CREATE POLICY "Moderators can update abuse reports"
  ON public.review_abuse_reports FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid() AND role IN ('super_admin', 'platform_moderator')
    )
  );

-- 9.4 public.review_moderation_logs Policies
CREATE POLICY "Moderators can view moderation logs"
  ON public.review_moderation_logs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid() AND role IN ('super_admin', 'platform_moderator')
    )
  );

CREATE POLICY "Moderators can insert moderation logs"
  ON public.review_moderation_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid() AND role IN ('super_admin', 'platform_moderator')
    )
  );

-- 9.5 public.course_rating_aggregates Policies
CREATE POLICY "Public can view course rating aggregates"
  ON public.course_rating_aggregates FOR SELECT
  USING (true);
