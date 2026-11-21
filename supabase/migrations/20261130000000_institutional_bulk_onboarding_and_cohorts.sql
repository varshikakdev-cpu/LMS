-- ============================================================================
-- Migration: 20261130000000_institutional_bulk_onboarding_and_cohorts.sql
-- Description: Milestone 5 Slice 5.5 — Institutional Bulk Onboarding,
--              CSV Roster Imports, Batch Invitations, Academic Cohorts,
--              and Group Course Assignments
-- ============================================================================

-- 1. Create tenant_cohorts table
CREATE TABLE IF NOT EXISTS public.tenant_cohorts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text NOT NULL,
  academic_period text,
  description text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_cohorts_code_tenant_unique UNIQUE (tenant_id, code)
);

CREATE INDEX IF NOT EXISTS idx_tenant_cohorts_tenant ON public.tenant_cohorts(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_tenant_cohorts_code ON public.tenant_cohorts(tenant_id, code);

COMMENT ON TABLE public.tenant_cohorts IS 'Tenant-scoped academic cohorts for organizing learners and tracking group progress';

-- 2. Create tenant_cohort_members table
CREATE TABLE IF NOT EXISTS public.tenant_cohort_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id uuid NOT NULL REFERENCES public.tenant_cohorts(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  student_identifier text,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_cohort_members_unique UNIQUE (cohort_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_cohort_members_cohort ON public.tenant_cohort_members(cohort_id);
CREATE INDEX IF NOT EXISTS idx_tenant_cohort_members_user ON public.tenant_cohort_members(user_id);
CREATE INDEX IF NOT EXISTS idx_tenant_cohort_members_tenant ON public.tenant_cohort_members(tenant_id);

COMMENT ON TABLE public.tenant_cohort_members IS 'Learner membership in academic cohorts with optional institutional student ID';

-- 3. Create tenant_cohort_instructors table
CREATE TABLE IF NOT EXISTS public.tenant_cohort_instructors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id uuid NOT NULL REFERENCES public.tenant_cohorts(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  instructor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_cohort_instructors_unique UNIQUE (cohort_id, instructor_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_cohort_instructors_cohort ON public.tenant_cohort_instructors(cohort_id);
CREATE INDEX IF NOT EXISTS idx_tenant_cohort_instructors_instructor ON public.tenant_cohort_instructors(instructor_id);

COMMENT ON TABLE public.tenant_cohort_instructors IS 'Instructors assigned to lead or mentor an academic cohort';

-- 4. Create tenant_cohort_courses table (Group Course Assignments)
CREATE TABLE IF NOT EXISTS public.tenant_cohort_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id uuid NOT NULL REFERENCES public.tenant_cohorts(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id integer NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  assigned_by uuid NOT NULL REFERENCES auth.users(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_cohort_courses_unique UNIQUE (cohort_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_tenant_cohort_courses_cohort ON public.tenant_cohort_courses(cohort_id);
CREATE INDEX IF NOT EXISTS idx_tenant_cohort_courses_course ON public.tenant_cohort_courses(course_id);

COMMENT ON TABLE public.tenant_cohort_courses IS 'Curricular course mappings assigned to an entire cohort';

-- 5. Create institutional_import_jobs table
CREATE TABLE IF NOT EXISTS public.institutional_import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  import_type text NOT NULL CHECK (import_type IN ('learner', 'staff')),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'validated', 'awaiting_approval', 'queued', 'processing', 'completed', 'partially_completed', 'failed', 'cancelled')),
  filename text NOT NULL,
  file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 10485760),
  row_count integer NOT NULL DEFAULT 0,
  valid_row_count integer NOT NULL DEFAULT 0,
  invalid_row_count integer NOT NULL DEFAULT 0,
  processed_row_count integer NOT NULL DEFAULT 0,
  successful_row_count integer NOT NULL DEFAULT 0,
  failed_row_count integer NOT NULL DEFAULT 0,
  skipped_row_count integer NOT NULL DEFAULT 0,
  default_role text NOT NULL DEFAULT 'student' CHECK (default_role IN ('student', 'teacher', 'admin')),
  target_cohort_id uuid REFERENCES public.tenant_cohorts(id) ON DELETE SET NULL,
  error_summary text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_institutional_import_jobs_tenant ON public.institutional_import_jobs(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_institutional_import_jobs_status ON public.institutional_import_jobs(tenant_id, status);

COMMENT ON TABLE public.institutional_import_jobs IS 'Asynchronous batch job tracker for institutional CSV roster imports';

-- 6. Create institutional_import_rows table
CREATE TABLE IF NOT EXISTS public.institutional_import_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.institutional_import_jobs(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  row_number integer NOT NULL,
  raw_data jsonb NOT NULL,
  normalized_email text NOT NULL,
  full_name text,
  resolved_role text NOT NULL CHECK (resolved_role IN ('student', 'teacher', 'admin')),
  student_identifier text,
  resolved_cohort_id uuid REFERENCES public.tenant_cohorts(id) ON DELETE SET NULL,
  validation_status text NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending', 'valid', 'invalid', 'duplicate_in_file', 'duplicate_existing_member', 'quota_exceeded', 'suspended_user')),
  processing_status text NOT NULL DEFAULT 'pending'
    CHECK (processing_status IN ('pending', 'invited', 'enrolled', 'skipped', 'failed')),
  error_message text,
  invitation_id uuid REFERENCES public.tenant_invitations(id) ON DELETE SET NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT institutional_import_rows_job_number_unique UNIQUE (job_id, row_number)
);

CREATE INDEX IF NOT EXISTS idx_institutional_import_rows_job ON public.institutional_import_rows(job_id, row_number);
CREATE INDEX IF NOT EXISTS idx_institutional_import_rows_email ON public.institutional_import_rows(tenant_id, normalized_email);

COMMENT ON TABLE public.institutional_import_rows IS 'Individual parsed rows and granular lifecycle state for institutional imports';

-- 7. Enable Row-Level Security
ALTER TABLE public.tenant_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_cohort_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_cohort_instructors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_cohort_courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_import_rows ENABLE ROW LEVEL SECURITY;

-- 8. RLS Policies: tenant_cohorts
DROP POLICY IF EXISTS "tenant_admins_manage_cohorts" ON public.tenant_cohorts;
CREATE POLICY "tenant_admins_manage_cohorts"
  ON public.tenant_cohorts
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = tenant_cohorts.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (SELECT 1 FROM public.super_admins WHERE super_admins.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "cohort_instructors_view_assigned_cohorts" ON public.tenant_cohorts;
CREATE POLICY "cohort_instructors_view_assigned_cohorts"
  ON public.tenant_cohorts
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_cohort_instructors
      WHERE tenant_cohort_instructors.cohort_id = tenant_cohorts.id
        AND tenant_cohort_instructors.instructor_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "cohort_students_view_enrolled_cohorts" ON public.tenant_cohorts;
CREATE POLICY "cohort_students_view_enrolled_cohorts"
  ON public.tenant_cohorts
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_cohort_members
      WHERE tenant_cohort_members.cohort_id = tenant_cohorts.id
        AND tenant_cohort_members.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "service_role_all_tenant_cohorts" ON public.tenant_cohorts;
CREATE POLICY "service_role_all_tenant_cohorts"
  ON public.tenant_cohorts
  FOR ALL
  USING (auth.role() = 'service_role');

-- 9. RLS Policies: tenant_cohort_members
DROP POLICY IF EXISTS "tenant_admins_manage_cohort_members" ON public.tenant_cohort_members;
CREATE POLICY "tenant_admins_manage_cohort_members"
  ON public.tenant_cohort_members
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = tenant_cohort_members.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (SELECT 1 FROM public.super_admins WHERE super_admins.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "cohort_instructors_view_members" ON public.tenant_cohort_members;
CREATE POLICY "cohort_instructors_view_members"
  ON public.tenant_cohort_members
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_cohort_instructors
      WHERE tenant_cohort_instructors.cohort_id = tenant_cohort_members.cohort_id
        AND tenant_cohort_instructors.instructor_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "students_view_own_cohort_membership" ON public.tenant_cohort_members;
CREATE POLICY "students_view_own_cohort_membership"
  ON public.tenant_cohort_members
  FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "service_role_all_cohort_members" ON public.tenant_cohort_members;
CREATE POLICY "service_role_all_cohort_members"
  ON public.tenant_cohort_members
  FOR ALL
  USING (auth.role() = 'service_role');

-- 10. RLS Policies: tenant_cohort_instructors
DROP POLICY IF EXISTS "tenant_admins_manage_cohort_instructors" ON public.tenant_cohort_instructors;
CREATE POLICY "tenant_admins_manage_cohort_instructors"
  ON public.tenant_cohort_instructors
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = tenant_cohort_instructors.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (SELECT 1 FROM public.super_admins WHERE super_admins.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "instructors_view_own_assignments" ON public.tenant_cohort_instructors;
CREATE POLICY "instructors_view_own_assignments"
  ON public.tenant_cohort_instructors
  FOR SELECT
  USING (instructor_id = auth.uid());

DROP POLICY IF EXISTS "service_role_all_cohort_instructors" ON public.tenant_cohort_instructors;
CREATE POLICY "service_role_all_cohort_instructors"
  ON public.tenant_cohort_instructors
  FOR ALL
  USING (auth.role() = 'service_role');

-- 11. RLS Policies: tenant_cohort_courses
DROP POLICY IF EXISTS "tenant_admins_manage_cohort_courses" ON public.tenant_cohort_courses;
CREATE POLICY "tenant_admins_manage_cohort_courses"
  ON public.tenant_cohort_courses
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = tenant_cohort_courses.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (SELECT 1 FROM public.super_admins WHERE super_admins.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "cohort_members_view_cohort_courses" ON public.tenant_cohort_courses;
CREATE POLICY "cohort_members_view_cohort_courses"
  ON public.tenant_cohort_courses
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_cohort_members
      WHERE tenant_cohort_members.cohort_id = tenant_cohort_courses.cohort_id
        AND tenant_cohort_members.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.tenant_cohort_instructors
      WHERE tenant_cohort_instructors.cohort_id = tenant_cohort_courses.cohort_id
        AND tenant_cohort_instructors.instructor_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "service_role_all_cohort_courses" ON public.tenant_cohort_courses;
CREATE POLICY "service_role_all_cohort_courses"
  ON public.tenant_cohort_courses
  FOR ALL
  USING (auth.role() = 'service_role');

-- 12. RLS Policies: institutional_import_jobs
DROP POLICY IF EXISTS "tenant_admins_manage_import_jobs" ON public.institutional_import_jobs;
CREATE POLICY "tenant_admins_manage_import_jobs"
  ON public.institutional_import_jobs
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = institutional_import_jobs.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (SELECT 1 FROM public.super_admins WHERE super_admins.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "service_role_all_import_jobs" ON public.institutional_import_jobs;
CREATE POLICY "service_role_all_import_jobs"
  ON public.institutional_import_jobs
  FOR ALL
  USING (auth.role() = 'service_role');

-- 13. RLS Policies: institutional_import_rows
DROP POLICY IF EXISTS "tenant_admins_manage_import_rows" ON public.institutional_import_rows;
CREATE POLICY "tenant_admins_manage_import_rows"
  ON public.institutional_import_rows
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE tenant_users.tenant_id = institutional_import_rows.tenant_id
        AND tenant_users.user_id = auth.uid()
        AND tenant_users.role = 'admin'
        AND tenant_users.status = 'active'
    )
    OR EXISTS (SELECT 1 FROM public.super_admins WHERE super_admins.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "service_role_all_import_rows" ON public.institutional_import_rows;
CREATE POLICY "service_role_all_import_rows"
  ON public.institutional_import_rows
  FOR ALL
  USING (auth.role() = 'service_role');

-- 14. Helper RPC: Bulk assign course to cohort members (idempotent, tenant-safe)
CREATE OR REPLACE FUNCTION public.assign_course_to_cohort_members(
  p_tenant_id uuid,
  p_cohort_id uuid,
  p_course_id integer,
  p_actor_id uuid
)
RETURNS TABLE (
  enrolled_count integer,
  already_enrolled_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_member_rec RECORD;
  v_enrolled integer := 0;
  v_already integer := 0;
  v_course_tenant_id uuid;
BEGIN
  -- Verify the course belongs to this tenant or is authorized
  SELECT tenant_id INTO v_course_tenant_id
  FROM public.courses
  WHERE course_id = p_course_id;

  IF v_course_tenant_id IS NULL OR v_course_tenant_id != p_tenant_id THEN
    RAISE EXCEPTION 'course_not_found_or_unauthorized'
      USING ERRCODE = '42501';
  END IF;

  -- Verify cohort belongs to tenant
  IF NOT EXISTS (
    SELECT 1 FROM public.tenant_cohorts
    WHERE id = p_cohort_id AND tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'cohort_not_found'
      USING ERRCODE = 'P0002';
  END IF;

  -- Record cohort course mapping
  INSERT INTO public.tenant_cohort_courses (cohort_id, tenant_id, course_id, assigned_by)
  VALUES (p_cohort_id, p_tenant_id, p_course_id, p_actor_id)
  ON CONFLICT (cohort_id, course_id) DO NOTHING;

  -- Iterate through active cohort members
  FOR v_member_rec IN
    SELECT tcm.user_id
    FROM public.tenant_cohort_members tcm
    JOIN public.tenant_users tu ON tu.user_id = tcm.user_id AND tu.tenant_id = p_tenant_id
    WHERE tcm.cohort_id = p_cohort_id
      AND tu.status = 'active'
  LOOP
    -- Check if already actively entitled
    IF EXISTS (
      SELECT 1 FROM public.entitlements
      WHERE user_id = v_member_rec.user_id
        AND course_id = p_course_id
        AND status = 'active'
    ) THEN
      v_already := v_already + 1;
    ELSE
      -- Issue admin_grant entitlement
      INSERT INTO public.entitlements (
        user_id,
        course_id,
        tenant_id,
        source_type,
        source_id,
        status,
        expires_at
      ) VALUES (
        v_member_rec.user_id,
        p_course_id,
        p_tenant_id,
        'admin_grant',
        NULL,
        'active',
        NULL
      )
      ON CONFLICT (user_id, course_id, source_type, source_id)
      DO UPDATE SET status = 'active', revoked_at = NULL;

      -- Dual write enrollment
      INSERT INTO public.enrollments (
        user_id,
        course_id,
        tenant_id,
        enrollment_date,
        status
      ) VALUES (
        v_member_rec.user_id,
        p_course_id,
        p_tenant_id,
        now(),
        'active'
      )
      ON CONFLICT (user_id, course_id)
      DO UPDATE SET status = 'active';

      v_enrolled := v_enrolled + 1;
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_enrolled, v_already;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_course_to_cohort_members(uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assign_course_to_cohort_members(uuid, uuid, integer, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.assign_course_to_cohort_members(uuid, uuid, integer, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_course_to_cohort_members(uuid, uuid, integer, uuid) TO service_role;
