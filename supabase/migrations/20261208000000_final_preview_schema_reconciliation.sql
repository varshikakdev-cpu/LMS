-- ============================================================================
-- Final Preview Recovery: Idempotent Schema Reconciliation
-- Reconciles the 5 historical Category-D migrations whose raw SQL referenced
-- outdated identifiers (courses(id), reviews(id), schools(id), owner_id,
-- text tenant_id) against the actual PostgreSQL schema:
--   - public.courses(course_id)
--   - public.reviews(review_id)
--   - public.tenants(id) / public.tenant_users
--   - storage.objects(owner)
--   - uuid tenant_id matching public.get_tenant_id()
-- ============================================================================

-- ─── 1. Content Read Gates (reconciles 20261022140000) ─────────────────────

DROP POLICY IF EXISTS "Users can view tenant lessons" ON public.lessons;
CREATE POLICY "Users can view tenant lessons" ON public.lessons
  FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      (SELECT public.is_tenant_staff())
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = lessons.course_id
          AND c.author_id = (SELECT auth.uid())
      )
      OR (
        status = 'published'
        AND (publish_at IS NULL OR publish_at <= now())
        AND public.has_course_access((SELECT auth.uid()), lessons.course_id::integer)
      )
      OR (
        is_preview = true
        AND status = 'published'
        AND (publish_at IS NULL OR publish_at <= now())
        AND COALESCE(
          (
            SELECT (ts.setting_value ->> 'enabled')::boolean
            FROM public.tenant_settings ts
            WHERE ts.tenant_id = (SELECT public.get_tenant_id())
              AND ts.setting_key = 'free_preview_enabled'
          ),
          true
        )
        AND EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.course_id = lessons.course_id
            AND c.status = 'published'
            AND c.tenant_id = lessons.tenant_id
        )
      )
    )
  );

DROP POLICY IF EXISTS "Students can view tenant exams" ON public.exams;
CREATE POLICY "Students can view tenant exams" ON public.exams
  FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      (SELECT public.is_tenant_staff())
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = exams.course_id
          AND c.author_id = (SELECT auth.uid())
      )
      OR (
        status = 'published'
        AND public.has_course_access((SELECT auth.uid()), exams.course_id)
      )
    )
  );

DROP POLICY IF EXISTS "Users can view tenant exercises" ON public.exercises;
CREATE POLICY "Users can view tenant exercises" ON public.exercises
  FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      (SELECT public.is_tenant_staff())
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = exercises.course_id
          AND c.author_id = (SELECT auth.uid())
      )
      OR (
        status = 'published'
        AND public.has_course_access((SELECT auth.uid()), exercises.course_id)
      )
    )
  );

DROP POLICY IF EXISTS "Users read payment proofs" ON storage.objects;
CREATE POLICY "Users read payment proofs" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (
      owner = (SELECT auth.uid())
      OR (SELECT public.is_super_admin())
      OR (
        (storage.foldername(name))[1] = 'student'
        AND (storage.foldername(name))[3] = (SELECT auth.uid())::text
      )
      OR (
        (storage.foldername(name))[1] = 'student'
        AND EXISTS (
          SELECT 1 FROM public.tenant_users tu
          WHERE tu.user_id = (SELECT auth.uid())
            AND tu.tenant_id::text = (storage.foldername(name))[2]
            AND tu.status = 'active'
            AND tu.role::text IN ('teacher', 'admin')
        )
      )
      OR (
        (storage.foldername(name))[1] = 'platform'
        AND EXISTS (
          SELECT 1 FROM public.tenant_users tu
          WHERE tu.user_id = (SELECT auth.uid())
            AND tu.tenant_id::text = (storage.foldername(name))[2]
            AND tu.status = 'active'
            AND tu.role::text = 'admin'
        )
      )
    )
  );

-- ─── 2. Assessment Engine Schema (reconciles 20261120150000) ──────────────

ALTER TABLE public.exam_questions DROP CONSTRAINT IF EXISTS exam_questions_question_type_check;
ALTER TABLE public.exam_questions ADD CONSTRAINT exam_questions_question_type_check
  CHECK (question_type IN ('true_false', 'multiple_choice', 'multi_select', 'short_answer', 'free_text'));

ALTER TABLE public.exams
  ADD COLUMN IF NOT EXISTS module_id uuid REFERENCES public.course_modules(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS max_attempts integer DEFAULT 1 CHECK (max_attempts IS NULL OR max_attempts >= 1),
  ADD COLUMN IF NOT EXISTS passing_score_percentage numeric(5,2) DEFAULT 70.00 CHECK (passing_score_percentage >= 0 AND passing_score_percentage <= 100),
  ADD COLUMN IF NOT EXISTS shuffle_questions boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS shuffle_options boolean DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_exams_module_id ON public.exams(module_id);
CREATE INDEX IF NOT EXISTS idx_exams_course_status ON public.exams(course_id, status);

CREATE TABLE IF NOT EXISTS public.question_banks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id bigint REFERENCES public.courses(course_id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_question_banks_tenant_course ON public.question_banks(tenant_id, course_id);

CREATE TABLE IF NOT EXISTS public.question_bank_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_id uuid NOT NULL REFERENCES public.question_banks(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  question_text text NOT NULL,
  question_type text NOT NULL CHECK (question_type IN ('true_false', 'multiple_choice', 'multi_select', 'short_answer', 'free_text')),
  points_possible integer NOT NULL DEFAULT 10 CHECK (points_possible >= 0),
  options jsonb DEFAULT '[]'::jsonb,
  correct_answer text,
  grading_rubric text,
  ai_grading_criteria text,
  expected_keywords text[] DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_question_bank_items_bank ON public.question_bank_items(bank_id, tenant_id);

CREATE TABLE IF NOT EXISTS public.exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  exam_id integer NOT NULL REFERENCES public.exams(exam_id) ON DELETE CASCADE,
  student_id uuid NOT NULL,
  attempt_number integer NOT NULL DEFAULT 1,
  started_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  expires_at timestamptz NOT NULL,
  submitted_at timestamptz,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'timed_out', 'abandoned')),
  saved_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  score numeric(5,2),
  points_earned numeric(6,2),
  points_possible numeric(6,2),
  passed boolean,
  feedback jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_exam_student_attempt UNIQUE (exam_id, student_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_student ON public.exam_attempts(exam_id, student_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_tenant_student ON public.exam_attempts(tenant_id, student_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_status ON public.exam_attempts(status);

ALTER TABLE public.question_banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "question_banks_staff_select" ON public.question_banks;
DROP POLICY IF EXISTS "question_banks_staff_all" ON public.question_banks;
CREATE POLICY "question_banks_staff_all" ON public.question_banks
  FOR ALL TO authenticated
  USING (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'))
  WITH CHECK (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'));

DROP POLICY IF EXISTS "question_bank_items_staff_select" ON public.question_bank_items;
DROP POLICY IF EXISTS "question_bank_items_staff_all" ON public.question_bank_items;
CREATE POLICY "question_bank_items_staff_all" ON public.question_bank_items
  FOR ALL TO authenticated
  USING (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'))
  WITH CHECK (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'));

DROP POLICY IF EXISTS "exam_attempts_select" ON public.exam_attempts;
CREATE POLICY "exam_attempts_select" ON public.exam_attempts
  FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      student_id = (SELECT auth.uid())
      OR (SELECT public.get_tenant_role()) IN ('teacher', 'admin')
    )
  );

DROP POLICY IF EXISTS "exam_attempts_insert" ON public.exam_attempts;
CREATE POLICY "exam_attempts_insert" ON public.exam_attempts
  FOR INSERT TO authenticated
  WITH CHECK (tenant_id = (SELECT public.get_tenant_id()) AND student_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "exam_attempts_update" ON public.exam_attempts;
CREATE POLICY "exam_attempts_update" ON public.exam_attempts
  FOR UPDATE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      (student_id = (SELECT auth.uid()) AND status = 'in_progress')
      OR (SELECT public.get_tenant_role()) IN ('teacher', 'admin')
    )
  )
  WITH CHECK (tenant_id = (SELECT public.get_tenant_id()));

-- ─── 3. AI Grading & Rubrics Schema (reconciles 20261120200000) ───────────

CREATE TABLE IF NOT EXISTS public.rubrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id bigint REFERENCES public.courses(course_id) ON DELETE CASCADE,
  exercise_id bigint REFERENCES public.exercises(id) ON DELETE SET NULL,
  exam_id integer REFERENCES public.exams(exam_id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  grading_policy text NOT NULL DEFAULT 'auto_approve' CHECK (grading_policy IN ('auto_approve', 'require_review', 'threshold_review')),
  criteria jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_max_points integer NOT NULL DEFAULT 100 CHECK (total_max_points > 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_rubrics_tenant_course ON public.rubrics(tenant_id, course_id);

CREATE TABLE IF NOT EXISTS public.rubric_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rubric_id uuid NOT NULL REFERENCES public.rubrics(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  version integer NOT NULL,
  criteria jsonb NOT NULL,
  total_max_points integer NOT NULL,
  grading_policy text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  published_by uuid NOT NULL,
  audit_note text,
  CONSTRAINT uq_rubric_version UNIQUE (rubric_id, version)
);

CREATE TABLE IF NOT EXISTS public.submission_ai_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  exercise_id bigint REFERENCES public.exercises(id) ON DELETE CASCADE,
  exam_id integer REFERENCES public.exams(exam_id) ON DELETE CASCADE,
  attempt_id uuid,
  student_id uuid NOT NULL,
  rubric_id uuid REFERENCES public.rubrics(id) ON DELETE SET NULL,
  rubric_version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending_evaluation' CHECK (status IN (
    'pending_evaluation', 'ai_evaluation_in_progress', 'ai_feedback_ready',
    'instructor_review_required', 'approved_grade', 'instructor_adjusted_grade',
    'rejected_evaluation', 'reassessment_requested', 'finalized_grade'
  )),
  proposed_score numeric(5,2),
  final_score numeric(5,2),
  passed boolean,
  confidence_score numeric(4,3),
  criterion_scores jsonb NOT NULL DEFAULT '[]'::jsonb,
  overall_feedback text,
  strengths text[] DEFAULT '{}',
  improvements text[] DEFAULT '{}',
  model_id text,
  provider_id text,
  prompt_tokens integer,
  completion_tokens integer,
  teacher_reviewer_id uuid,
  reviewed_at timestamptz,
  teacher_notes text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.grading_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  evaluation_id uuid NOT NULL REFERENCES public.submission_ai_evaluations(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  previous_status text,
  new_status text,
  previous_score numeric(5,2),
  new_score numeric(5,2),
  justification text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.rubrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rubric_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_ai_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grading_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rubrics_staff_all" ON public.rubrics;
CREATE POLICY "rubrics_staff_all" ON public.rubrics
  FOR ALL TO authenticated
  USING (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'))
  WITH CHECK (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'));

DROP POLICY IF EXISTS "rubric_versions_staff_select" ON public.rubric_versions;
CREATE POLICY "rubric_versions_staff_select" ON public.rubric_versions
  FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'));

DROP POLICY IF EXISTS "sub_ai_eval_staff_all" ON public.submission_ai_evaluations;
CREATE POLICY "sub_ai_eval_staff_all" ON public.submission_ai_evaluations
  FOR ALL TO authenticated
  USING (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'))
  WITH CHECK (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'));

DROP POLICY IF EXISTS "sub_ai_eval_student_select" ON public.submission_ai_evaluations;
CREATE POLICY "sub_ai_eval_student_select" ON public.submission_ai_evaluations
  FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND student_id = (SELECT auth.uid())
    AND status IN ('ai_feedback_ready', 'approved_grade', 'instructor_adjusted_grade', 'finalized_grade')
  );

DROP POLICY IF EXISTS "grading_audit_staff_select" ON public.grading_audit_logs;
CREATE POLICY "grading_audit_staff_select" ON public.grading_audit_logs
  FOR SELECT TO authenticated
  USING (tenant_id = (SELECT public.get_tenant_id()) AND (SELECT public.get_tenant_role()) IN ('teacher', 'admin'));

-- ─── 4. Verifiable Credentials Hardening (reconciles 20261120210000) ──────

ALTER TABLE public.issuer_keys
  ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS status varchar(50) DEFAULT 'active' CHECK (status IN ('active', 'rotated', 'revoked')),
  ADD COLUMN IF NOT EXISTS rotated_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_issuer_keys_tenant ON public.issuer_keys(tenant_id);
CREATE INDEX IF NOT EXISTS idx_issuer_keys_status ON public.issuer_keys(status);

ALTER TABLE public.certificates
  ADD COLUMN IF NOT EXISTS signing_key_id uuid REFERENCES public.issuer_keys(key_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS credential_status_id uuid;

CREATE INDEX IF NOT EXISTS idx_certificates_signing_key ON public.certificates(signing_key_id);

CREATE TABLE IF NOT EXISTS public.credential_status_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id uuid NOT NULL REFERENCES public.certificates(certificate_id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  status varchar(50) NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'suspended', 'revoked')),
  revocation_reason text,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT uq_credential_status_certificate UNIQUE (certificate_id)
);

CREATE TABLE IF NOT EXISTS public.credential_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_id uuid REFERENCES public.certificates(certificate_id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id),
  event_type varchar(50) NOT NULL CHECK (event_type IN ('issued', 'revoked', 'verified', 'key_rotated', 'tamper_detected')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.credential_status_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_status_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.credential_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credential_audit_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_view_credential_status" ON public.credential_status_entries;
CREATE POLICY "public_view_credential_status" ON public.credential_status_entries
  FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "staff_manage_credential_status" ON public.credential_status_entries;
CREATE POLICY "staff_manage_credential_status" ON public.credential_status_entries
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = credential_status_entries.tenant_id
        AND tu.user_id = (SELECT auth.uid())
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

DROP POLICY IF EXISTS "staff_view_credential_audit" ON public.credential_audit_events;
CREATE POLICY "staff_view_credential_audit" ON public.credential_audit_events
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = credential_audit_events.tenant_id
        AND tu.user_id = (SELECT auth.uid())
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

DROP POLICY IF EXISTS "service_record_credential_audit" ON public.credential_audit_events;
CREATE POLICY "service_record_credential_audit" ON public.credential_audit_events
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = credential_audit_events.tenant_id
        AND tu.user_id = (SELECT auth.uid())
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

DROP POLICY IF EXISTS "tenant_staff_view_issuer_keys" ON public.issuer_keys;
CREATE POLICY "tenant_staff_view_issuer_keys" ON public.issuer_keys
  FOR SELECT TO authenticated
  USING (
    tenant_id IS NULL OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = issuer_keys.tenant_id
        AND tu.user_id = (SELECT auth.uid())
        AND tu.status = 'active'
        AND tu.role::text IN ('admin', 'teacher')
    )
  );

DROP POLICY IF EXISTS "tenant_staff_manage_issuer_keys" ON public.issuer_keys;
CREATE POLICY "tenant_staff_manage_issuer_keys" ON public.issuer_keys
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = issuer_keys.tenant_id
        AND tu.user_id = (SELECT auth.uid())
        AND tu.status = 'active'
        AND tu.role::text = 'admin'
    )
  );

-- ─── 5. Marketplace Verified Reviews (reconciles 20261123000000) ───────────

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

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reviews_status_check') THEN
    ALTER TABLE public.reviews
      ADD CONSTRAINT reviews_status_check
      CHECK (status IN ('pending', 'published', 'flagged', 'hidden', 'removed'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.review_edit_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id integer NOT NULL REFERENCES public.reviews(review_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  previous_rating integer NOT NULL CHECK (previous_rating >= 1 AND previous_rating <= 5),
  previous_text text,
  new_rating integer NOT NULL CHECK (new_rating >= 1 AND new_rating <= 5),
  new_text text,
  edited_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.review_abuse_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id integer NOT NULL REFERENCES public.reviews(review_id) ON DELETE CASCADE,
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

CREATE TABLE IF NOT EXISTS public.review_moderation_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id integer NOT NULL REFERENCES public.reviews(review_id) ON DELETE CASCADE,
  moderator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('flag', 'hide', 'restore', 'remove', 'dismiss_report', 'reinstate')),
  reason text NOT NULL,
  previous_status text,
  new_status text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.course_rating_aggregates (
  course_id bigint PRIMARY KEY REFERENCES public.courses(course_id) ON DELETE CASCADE,
  total_reviews integer NOT NULL DEFAULT 0 CHECK (total_reviews >= 0),
  average_rating numeric(3,2) NOT NULL DEFAULT 0.00 CHECK (average_rating >= 0 AND average_rating <= 5),
  star_1_count integer NOT NULL DEFAULT 0 CHECK (star_1_count >= 0),
  star_2_count integer NOT NULL DEFAULT 0 CHECK (star_2_count >= 0),
  star_3_count integer NOT NULL DEFAULT 0 CHECK (star_3_count >= 0),
  star_4_count integer NOT NULL DEFAULT 0 CHECK (star_4_count >= 0),
  star_5_count integer NOT NULL DEFAULT 0 CHECK (star_5_count >= 0),
  last_recalculated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE OR REPLACE FUNCTION public.recalculate_course_rating_aggregates(p_course_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total integer;
  v_avg numeric(3,2);
  v_s1 integer; v_s2 integer; v_s3 integer; v_s4 integer; v_s5 integer;
BEGIN
  SELECT
    count(*)::integer,
    coalesce(round(avg(rating)::numeric, 2), 0.00),
    count(*) FILTER (WHERE rating = 1)::integer,
    count(*) FILTER (WHERE rating = 2)::integer,
    count(*) FILTER (WHERE rating = 3)::integer,
    count(*) FILTER (WHERE rating = 4)::integer,
    count(*) FILTER (WHERE rating = 5)::integer
  INTO v_total, v_avg, v_s1, v_s2, v_s3, v_s4, v_s5
  FROM public.reviews
  WHERE entity_type = 'courses'
    AND entity_id = p_course_id
    AND status = 'published';

  INSERT INTO public.course_rating_aggregates (
    course_id, total_reviews, average_rating,
    star_1_count, star_2_count, star_3_count, star_4_count, star_5_count,
    last_recalculated_at
  ) VALUES (
    p_course_id, v_total, v_avg, v_s1, v_s2, v_s3, v_s4, v_s5, CURRENT_TIMESTAMP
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

  UPDATE public.marketplace_listings
  SET
    rating_avg = CASE WHEN v_total > 0 THEN v_avg ELSE NULL END,
    rating_count = v_total
  WHERE course_id = p_course_id;
END;
$$;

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
  v_order_id uuid;
BEGIN
  IF NEW.entity_type = 'courses' THEN
    SELECT author_id, tenant_id INTO v_course_author_id, v_course_tenant_id
    FROM public.courses
    WHERE course_id = NEW.entity_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid course: Course ID % does not exist.', NEW.entity_id;
    END IF;

    IF NEW.user_id = v_course_author_id THEN
      RAISE EXCEPTION 'Conflict of interest: Course instructor/author cannot review their own course.';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_id = v_course_tenant_id
        AND user_id = NEW.user_id
        AND status = 'active'
        AND role::text IN ('admin', 'teacher')
    ) THEN
      RAISE EXCEPTION 'Conflict of interest: Institutional staff and instructors cannot review courses from their own school.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.enrollments
      WHERE course_id = NEW.entity_id AND user_id = NEW.user_id AND status = 'active'
    ) INTO v_has_active_enrollment;

    SELECT EXISTS (
      SELECT 1 FROM public.entitlements
      WHERE course_id = NEW.entity_id AND user_id = NEW.user_id AND status = 'active'
    ) INTO v_has_active_entitlement;

    IF NOT v_has_active_enrollment AND NOT v_has_active_entitlement THEN
      RAISE EXCEPTION 'Review eligibility violation: User has no active enrollment or entitlement for this course.';
    END IF;

    SELECT o.id INTO v_order_id
    FROM public.marketplace_orders o
    JOIN public.marketplace_order_items oi ON oi.order_id = o.id
    WHERE o.buyer_id = NEW.user_id
      AND oi.course_id = NEW.entity_id
      AND o.status = 'completed'
      AND COALESCE(o.payment_provider, '') <> 'simulator'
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

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_edit_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_abuse_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_moderation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_rating_aggregates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view reviews" ON public.reviews;
DROP POLICY IF EXISTS "Public can view published reviews" ON public.reviews;
CREATE POLICY "Public can view published reviews"
  ON public.reviews FOR SELECT
  USING (
    status = 'published'
    OR (auth.uid() IS NOT NULL AND auth.uid() = user_id)
    OR public.is_super_admin()
  );

DROP POLICY IF EXISTS "Public can view course rating aggregates" ON public.course_rating_aggregates;
CREATE POLICY "Public can view course rating aggregates"
  ON public.course_rating_aggregates FOR SELECT
  USING (true);
