-- ============================================================================
-- Milestone 6.1 — Community Foundation, Scoped Spaces & Entitlement RLS
-- Baseline: 5abb3e82eed3ca240636196c05e5f4b5c95dc7dc
-- Non-destructive forward migration preserving all existing community data.
-- ============================================================================

-- 1. Create scoped community_spaces table (institution, course, cohort only; NO global public)
CREATE TABLE IF NOT EXISTS public.community_spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  space_type text NOT NULL CHECK (space_type IN ('institution', 'course', 'cohort')),
  course_id integer REFERENCES public.courses(course_id) ON DELETE CASCADE,
  cohort_id uuid REFERENCES public.tenant_cohorts(id) ON DELETE CASCADE,
  slug text NOT NULL,
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private')),
  minor_safe_mode boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT community_spaces_scope_check CHECK (
    (space_type = 'institution' AND course_id IS NULL AND cohort_id IS NULL) OR
    (space_type = 'course' AND course_id IS NOT NULL AND cohort_id IS NULL) OR
    (space_type = 'cohort' AND cohort_id IS NOT NULL AND course_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_community_spaces_unique_institution
  ON public.community_spaces (tenant_id)
  WHERE space_type = 'institution' AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_community_spaces_unique_course
  ON public.community_spaces (tenant_id, course_id)
  WHERE space_type = 'course' AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_community_spaces_unique_cohort
  ON public.community_spaces (tenant_id, cohort_id)
  WHERE space_type = 'cohort' AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_community_spaces_tenant_status
  ON public.community_spaces (tenant_id, space_type, status);

-- 2. Extend community_posts and community_comments non-destructively
ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS space_id uuid REFERENCES public.community_spaces(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cohort_id uuid REFERENCES public.tenant_cohorts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS content_hash text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'community_posts_single_scope_check'
  ) THEN
    ALTER TABLE public.community_posts
      ADD CONSTRAINT community_posts_single_scope_check
      CHECK (NOT (course_id IS NOT NULL AND cohort_id IS NOT NULL));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_community_posts_space
  ON public.community_posts (space_id, created_at DESC)
  WHERE space_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_community_posts_cohort
  ON public.community_posts (tenant_id, cohort_id, created_at DESC)
  WHERE cohort_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_community_posts_dedup
  ON public.community_posts (tenant_id, author_id, content_hash, created_at DESC)
  WHERE content_hash IS NOT NULL;

ALTER TABLE public.community_comments
  ADD COLUMN IF NOT EXISTS content_hash text;

CREATE INDEX IF NOT EXISTS idx_community_comments_dedup
  ON public.community_comments (tenant_id, author_id, post_id, content_hash, created_at DESC)
  WHERE content_hash IS NOT NULL;

-- 3. Non-destructive backfill of spaces for existing community_posts
INSERT INTO public.community_spaces (tenant_id, space_type, slug, title, status, visibility)
SELECT DISTINCT
  p.tenant_id,
  'institution',
  'institution-general',
  'Institution Community',
  'active',
  'private'
FROM public.community_posts p
WHERE p.course_id IS NULL
  AND p.cohort_id IS NULL
ON CONFLICT DO NOTHING;

INSERT INTO public.community_spaces (tenant_id, space_type, course_id, slug, title, status, visibility)
SELECT DISTINCT
  p.tenant_id,
  'course',
  p.course_id,
  'course-' || p.course_id::text,
  COALESCE(c.title, 'Course ' || p.course_id::text) || ' Community',
  'active',
  'private'
FROM public.community_posts p
JOIN public.courses c ON c.course_id = p.course_id AND c.tenant_id = p.tenant_id
WHERE p.course_id IS NOT NULL
ON CONFLICT DO NOTHING;

UPDATE public.community_posts p
SET space_id = s.id
FROM public.community_spaces s
WHERE p.space_id IS NULL
  AND p.tenant_id = s.tenant_id
  AND s.status = 'active'
  AND (
    (p.course_id IS NULL AND p.cohort_id IS NULL AND s.space_type = 'institution') OR
    (p.course_id IS NOT NULL AND s.space_type = 'course' AND s.course_id = p.course_id)
  );

-- 4. Authorization & Security Helper Functions
CREATE OR REPLACE FUNCTION public.community_cohort_accessible(_tenant_id uuid, _cohort_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    _tenant_id = get_tenant_id()
    AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = _tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
    )
    AND EXISTS (
      SELECT 1 FROM public.tenant_cohorts tc
      WHERE tc.id = _cohort_id
        AND tc.tenant_id = _tenant_id
        AND tc.status = 'active'
    )
    AND (
      get_tenant_role() = 'admin'
      OR is_super_admin()
      OR EXISTS (
        SELECT 1 FROM public.tenant_cohort_members tcm
        WHERE tcm.cohort_id = _cohort_id
          AND tcm.tenant_id = _tenant_id
          AND tcm.user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.tenant_cohort_instructors tci
        WHERE tci.cohort_id = _cohort_id
          AND tci.tenant_id = _tenant_id
          AND tci.instructor_id = auth.uid()
      )
    );
$function$;

CREATE OR REPLACE FUNCTION public.community_space_accessible(_space_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.community_spaces s
    WHERE s.id = _space_id
      AND s.tenant_id = get_tenant_id()
      AND (
        is_super_admin()
        OR EXISTS (
          SELECT 1 FROM public.tenant_users tu
          WHERE tu.tenant_id = s.tenant_id
            AND tu.user_id = auth.uid()
            AND tu.status = 'active'
        )
      )
      AND (
        (s.space_type = 'institution')
        OR (
          s.space_type = 'course'
          AND s.course_id IS NOT NULL
          AND (
            get_tenant_role() IN ('teacher', 'admin')
            OR is_super_admin()
            OR has_course_access(auth.uid(), s.course_id)
          )
        )
        OR (
          s.space_type = 'cohort'
          AND s.cohort_id IS NOT NULL
          AND community_cohort_accessible(s.tenant_id, s.cohort_id)
        )
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.community_can_write(_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    _tenant_id = get_tenant_id()
    AND EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = _tenant_id
        AND tu.user_id = auth.uid()
        AND tu.status = 'active'
    )
    AND community_enabled(_tenant_id)
    AND NOT community_is_muted(_tenant_id, auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.community_post_target_v2_ok(
  _tenant_id uuid,
  _course_id integer,
  _lesson_id integer,
  _cohort_id uuid,
  _space_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    NOT (_course_id IS NOT NULL AND _cohort_id IS NOT NULL)
    AND (
      _space_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.community_spaces s
        WHERE s.id = _space_id
          AND s.tenant_id = _tenant_id
          AND s.status = 'active'
          AND community_space_accessible(s.id)
          AND (
            (s.space_type = 'institution' AND _course_id IS NULL AND _cohort_id IS NULL)
            OR (s.space_type = 'course' AND s.course_id = _course_id AND _cohort_id IS NULL)
            OR (s.space_type = 'cohort' AND s.cohort_id = _cohort_id AND _course_id IS NULL)
          )
      )
    )
    AND CASE
      WHEN _cohort_id IS NOT NULL THEN
        _lesson_id IS NULL
        AND community_cohort_accessible(_tenant_id, _cohort_id)
      WHEN _course_id IS NULL THEN
        _lesson_id IS NULL
        AND (
          get_tenant_role() IN ('teacher', 'admin')
          OR community_setting_on(_tenant_id, 'community_student_posts_school_feed')
        )
      ELSE
        EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.course_id = _course_id AND c.tenant_id = _tenant_id
        )
        AND (
          get_tenant_role() IN ('teacher', 'admin')
          OR has_course_access(auth.uid(), _course_id)
        )
        AND (
          _lesson_id IS NULL
          OR EXISTS (
            SELECT 1 FROM public.lessons l
            WHERE l.id = _lesson_id AND l.course_id = _course_id
          )
        )
    END;
$function$;

-- Atomic DB-backed rate limit & duplicate submission guard (advisory lock prevents concurrent bypass)
CREATE OR REPLACE FUNCTION public.check_and_record_community_write(
  _tenant_id uuid,
  _user_id uuid,
  _kind text,
  _content_hash text,
  _target_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_active boolean;
  v_muted boolean;
  v_recent_count integer;
  v_duplicate_exists boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(_tenant_id::text || ':' || _user_id::text || ':' || _kind));

  SELECT EXISTS (
    SELECT 1 FROM public.tenant_users
    WHERE tenant_id = _tenant_id AND user_id = _user_id AND status = 'active'
  ) INTO v_active;

  IF NOT v_active THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'suspended');
  END IF;

  SELECT community_is_muted(_tenant_id, _user_id) INTO v_muted;
  IF v_muted THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'muted');
  END IF;

  IF _kind = 'post' THEN
    SELECT count(*) INTO v_recent_count
    FROM public.community_posts
    WHERE tenant_id = _tenant_id
      AND author_id = _user_id
      AND created_at >= now() - interval '10 minutes';

    IF v_recent_count >= 10 THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit');
    END IF;

    IF _content_hash IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.community_posts
        WHERE tenant_id = _tenant_id
          AND author_id = _user_id
          AND content_hash = _content_hash
          AND created_at >= now() - interval '5 minutes'
      ) INTO v_duplicate_exists;

      IF v_duplicate_exists THEN
        RETURN jsonb_build_object('allowed', false, 'reason', 'duplicate');
      END IF;
    END IF;
  ELSIF _kind = 'comment' THEN
    SELECT count(*) INTO v_recent_count
    FROM public.community_comments
    WHERE tenant_id = _tenant_id
      AND author_id = _user_id
      AND created_at >= now() - interval '10 minutes';

    IF v_recent_count >= 30 THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'rate_limit');
    END IF;

    IF _content_hash IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.community_comments
        WHERE tenant_id = _tenant_id
          AND author_id = _user_id
          AND (_target_id IS NULL OR post_id = _target_id)
          AND content_hash = _content_hash
          AND created_at >= now() - interval '5 minutes'
      ) INTO v_duplicate_exists;

      IF v_duplicate_exists THEN
        RETURN jsonb_build_object('allowed', false, 'reason', 'duplicate');
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object('allowed', true);
END;
$function$;

-- 5. Enable RLS on community_spaces
ALTER TABLE public.community_spaces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can view accessible community spaces" ON public.community_spaces;
CREATE POLICY "Members can view accessible community spaces"
  ON public.community_spaces
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND (
      is_super_admin()
      OR community_space_accessible(id)
    )
  );

DROP POLICY IF EXISTS "Staff can manage community spaces" ON public.community_spaces;
CREATE POLICY "Staff can manage community spaces"
  ON public.community_spaces
  FOR ALL
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND (
      is_super_admin()
      OR (SELECT get_tenant_role()) = 'admin'
      OR (space_type = 'course' AND (SELECT get_tenant_role()) = 'teacher')
    )
  )
  WITH CHECK (
    tenant_id = (SELECT get_tenant_id())
    AND (
      is_super_admin()
      OR (SELECT get_tenant_role()) = 'admin'
      OR (space_type = 'course' AND (SELECT get_tenant_role()) = 'teacher')
    )
  );

-- 6. Replace legacy enrollments-based RLS on community_posts with entitlements + cohort isolation
DROP POLICY IF EXISTS "Enrolled users can view visible course posts" ON public.community_posts;
DROP POLICY IF EXISTS "Entitled users can view visible course posts" ON public.community_posts;
CREATE POLICY "Entitled users can view visible course posts"
  ON public.community_posts
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND is_hidden = false
    AND course_id IS NOT NULL
    AND cohort_id IS NULL
    AND (
      (SELECT get_tenant_role()) = ANY (ARRAY['teacher'::text, 'admin'::text])
      OR has_course_access((SELECT auth.uid()), course_id)
    )
  );

DROP POLICY IF EXISTS "Users can view visible school-level posts" ON public.community_posts;
CREATE POLICY "Users can view visible school-level posts"
  ON public.community_posts
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND is_hidden = false
    AND course_id IS NULL
    AND cohort_id IS NULL
  );

DROP POLICY IF EXISTS "Cohort members can view visible cohort posts" ON public.community_posts;
CREATE POLICY "Cohort members can view visible cohort posts"
  ON public.community_posts
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND is_hidden = false
    AND cohort_id IS NOT NULL
    AND course_id IS NULL
    AND community_cohort_accessible(tenant_id, cohort_id)
  );

DROP POLICY IF EXISTS "Members can create posts" ON public.community_posts;
CREATE POLICY "Members can create posts"
  ON public.community_posts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND community_can_write(tenant_id)
    AND (NOT is_pinned)
    AND (NOT is_locked)
    AND (NOT is_hidden)
    AND (comment_count = 0)
    AND (reaction_count = 0)
    AND (
      get_tenant_role() = ANY (ARRAY['teacher'::text, 'admin'::text])
      OR (
        post_type = ANY (ARRAY['standard'::text, 'poll'::text, 'question'::text])
        AND (NOT is_graded)
        AND milestone_type IS NULL
        AND milestone_data IS NULL
        AND (post_type <> 'poll'::text OR community_setting_on(tenant_id, 'community_student_polls'::text))
      )
    )
    AND community_post_target_v2_ok(tenant_id, course_id, lesson_id, cohort_id, space_id)
  );

-- 7. Update community_comments SELECT policy so cohort & entitlement boundaries propagate cleanly
DROP POLICY IF EXISTS "Users can view visible comments on accessible posts" ON public.community_comments;
CREATE POLICY "Users can view visible comments on accessible posts"
  ON public.community_comments
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = (SELECT get_tenant_id())
    AND is_hidden = false
    AND EXISTS (
      SELECT 1 FROM public.community_posts p
      WHERE p.id = community_comments.post_id
        AND p.tenant_id = (SELECT get_tenant_id())
        AND p.is_hidden = false
    )
  );
