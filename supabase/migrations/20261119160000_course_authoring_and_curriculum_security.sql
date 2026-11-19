-- Course Authoring & Curriculum Security Hardening
-- Milestone 1 Slice 1.4
--
-- Fixes:
-- 1. courses: Adds marketplace distribution and approval columns with strict approval boundaries.
-- 2. courses: Grants course authors DELETE permissions on their own courses (eliminating service-role dependency).
-- 3. lessons: Enforces author-or-admin ownership on INSERT, UPDATE, DELETE (preventing cross-teacher curriculum tampering).
-- 4. lessons: Restricts draft lesson SELECT to course author and tenant admin (closing cross-teacher draft discovery).
-- 5. exams: Enforces author-or-admin ownership on INSERT, UPDATE, DELETE and restricts draft SELECT.
-- 6. exercises: Enforces author-or-admin ownership on INSERT, UPDATE, DELETE and restricts draft SELECT.
-- 7. lesson_resources: Aligns tenant isolation with get_tenant_id().

-- ---------------------------------------------------------------------------
-- 1. COURSES: Marketplace publishing boundaries & author delete policy
-- ---------------------------------------------------------------------------

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS distribution_scope text NOT NULL DEFAULT 'tenant'
    CHECK (distribution_scope IN ('tenant', 'marketplace')),
  ADD COLUMN IF NOT EXISTS marketplace_status text NOT NULL DEFAULT 'not_requested'
    CHECK (marketplace_status IN ('not_requested', 'pending_review', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS marketplace_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS marketplace_reviewed_by uuid;

-- Author delete policy for courses
DROP POLICY IF EXISTS "Teachers can delete own courses" ON public.courses;
CREATE POLICY "Teachers can delete own courses"
  ON public.courses FOR DELETE TO authenticated
  USING (
    author_id = (SELECT auth.uid())
    AND tenant_id = (SELECT public.get_tenant_id())
  );

-- Trigger: Prevent non-super-admins from approving marketplace publishing
CREATE OR REPLACE FUNCTION public.check_course_marketplace_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  -- If marketplace_status is changing to 'approved'
  IF NEW.marketplace_status = 'approved' AND (OLD.marketplace_status IS DISTINCT FROM 'approved') THEN
    IF NOT public.is_super_admin() THEN
      RAISE EXCEPTION 'Only platform super administrators can approve courses for marketplace publication';
    END IF;
    NEW.marketplace_reviewed_at = now();
    NEW.marketplace_reviewed_by = auth.uid();
  END IF;

  -- If status is requested for review, record timestamp
  IF NEW.marketplace_status = 'pending_review' AND (OLD.marketplace_status IS DISTINCT FROM 'pending_review') THEN
    NEW.marketplace_reviewed_at = NULL;
    NEW.marketplace_reviewed_by = NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_course_marketplace_approval ON public.courses;
CREATE TRIGGER trg_course_marketplace_approval
  BEFORE INSERT OR UPDATE OF marketplace_status ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION public.check_course_marketplace_approval();

-- ---------------------------------------------------------------------------
-- 2. LESSONS: Author-or-admin ownership and draft isolation
-- ---------------------------------------------------------------------------

-- INSERT: author of the course or admin
DROP POLICY IF EXISTS "Teachers and admins can create lessons" ON public.lessons;
CREATE POLICY "Teachers and admins can create lessons"
  ON public.lessons FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lessons.course_id
        AND c.tenant_id = lessons.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- UPDATE: author of the course or admin
DROP POLICY IF EXISTS "Teachers and admins can update tenant lessons" ON public.lessons;
CREATE POLICY "Teachers and admins can update tenant lessons"
  ON public.lessons FOR UPDATE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lessons.course_id
        AND c.tenant_id = lessons.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  )
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lessons.course_id
        AND c.tenant_id = lessons.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- DELETE: author of the course or admin
DROP POLICY IF EXISTS "Admins can delete tenant lessons" ON public.lessons;
DROP POLICY IF EXISTS "Authors and admins can delete lessons" ON public.lessons;
CREATE POLICY "Authors and admins can delete lessons"
  ON public.lessons FOR DELETE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = lessons.course_id
        AND c.tenant_id = lessons.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- SELECT: drafts visible only to author or admin; students see published entitled or preview
DROP POLICY IF EXISTS "Users can view tenant lessons" ON public.lessons;
CREATE POLICY "Users can view tenant lessons"
  ON public.lessons FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      -- Tenant admin or super admin can view all lessons
      ((SELECT public.get_tenant_role()) = 'admin' OR (SELECT public.is_super_admin()))
      -- Course author can view all lessons in their own course
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = lessons.course_id
          AND c.author_id = (SELECT auth.uid())
      )
      -- Entitled student: published and already live
      OR (
        status = 'published'
        AND (publish_at IS NULL OR publish_at <= now())
        AND public.has_course_access((SELECT auth.uid()), lessons.course_id::integer)
      )
      -- Free preview, only while school switch is on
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

-- ---------------------------------------------------------------------------
-- 3. EXAMS: Author-or-admin ownership and draft isolation
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Teachers and admins can create exams" ON public.exams;
CREATE POLICY "Teachers and admins can create exams"
  ON public.exams FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exams.course_id
        AND c.tenant_id = exams.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

DROP POLICY IF EXISTS "Teachers and admins can update tenant exams" ON public.exams;
CREATE POLICY "Teachers and admins can update tenant exams"
  ON public.exams FOR UPDATE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exams.course_id
        AND c.tenant_id = exams.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  )
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exams.course_id
        AND c.tenant_id = exams.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

DROP POLICY IF EXISTS "Admins can delete tenant exams" ON public.exams;
DROP POLICY IF EXISTS "Authors and admins can delete exams" ON public.exams;
CREATE POLICY "Authors and admins can delete exams"
  ON public.exams FOR DELETE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exams.course_id
        AND c.tenant_id = exams.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

DROP POLICY IF EXISTS "Students can view tenant exams" ON public.exams;
CREATE POLICY "Students can view tenant exams"
  ON public.exams FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      ((SELECT public.get_tenant_role()) = 'admin' OR (SELECT public.is_super_admin()))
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

-- ---------------------------------------------------------------------------
-- 4. EXERCISES: Author-or-admin ownership and draft isolation
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Teachers and admins can create exercises" ON public.exercises;
CREATE POLICY "Teachers and admins can create exercises"
  ON public.exercises FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exercises.course_id
        AND c.tenant_id = exercises.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

DROP POLICY IF EXISTS "Teachers and admins can update tenant exercises" ON public.exercises;
CREATE POLICY "Teachers and admins can update tenant exercises"
  ON public.exercises FOR UPDATE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exercises.course_id
        AND c.tenant_id = exercises.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  )
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exercises.course_id
        AND c.tenant_id = exercises.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

DROP POLICY IF EXISTS "Admins can delete tenant exercises" ON public.exercises;
DROP POLICY IF EXISTS "Authors and admins can delete exercises" ON public.exercises;
CREATE POLICY "Authors and admins can delete exercises"
  ON public.exercises FOR DELETE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = exercises.course_id
        AND c.tenant_id = exercises.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

DROP POLICY IF EXISTS "Users can view tenant exercises" ON public.exercises;
CREATE POLICY "Users can view tenant exercises"
  ON public.exercises FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      ((SELECT public.get_tenant_role()) = 'admin' OR (SELECT public.is_super_admin()))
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

-- ---------------------------------------------------------------------------
-- 5. LESSON_RESOURCES: Decouple JWT claims to get_tenant_id()
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "lesson_resources_insert" ON public.lesson_resources;
CREATE POLICY "lesson_resources_insert" ON public.lesson_resources
  FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      EXISTS (
        SELECT 1 FROM public.lessons l
        JOIN public.courses c ON c.course_id = l.course_id
        WHERE l.id = lesson_resources.lesson_id
          AND c.author_id = (SELECT auth.uid())
      )
      OR (SELECT public.get_tenant_role()) = 'admin'
      OR (SELECT public.is_super_admin())
    )
  );

DROP POLICY IF EXISTS "lesson_resources_update" ON public.lesson_resources;
CREATE POLICY "lesson_resources_update" ON public.lesson_resources
  FOR UPDATE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      EXISTS (
        SELECT 1 FROM public.lessons l
        JOIN public.courses c ON c.course_id = l.course_id
        WHERE l.id = lesson_resources.lesson_id
          AND c.author_id = (SELECT auth.uid())
      )
      OR (SELECT public.get_tenant_role()) = 'admin'
      OR (SELECT public.is_super_admin())
    )
  );

DROP POLICY IF EXISTS "lesson_resources_delete" ON public.lesson_resources;
CREATE POLICY "lesson_resources_delete" ON public.lesson_resources
  FOR DELETE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      EXISTS (
        SELECT 1 FROM public.lessons l
        JOIN public.courses c ON c.course_id = l.course_id
        WHERE l.id = lesson_resources.lesson_id
          AND c.author_id = (SELECT auth.uid())
      )
      OR (SELECT public.get_tenant_role()) = 'admin'
      OR (SELECT public.is_super_admin())
    )
  );
