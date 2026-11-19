-- Milestone 2, Slice 2.1: Hierarchical Curriculum Schema & Backward-Compatible Migration
--
-- Introduces course_modules (Course -> Module -> Lessons) hierarchy.
-- Additive & backward-compatible: preserves lessons.course_id, lesson_completions, and existing sequences.
-- Enforces tenant isolation, author/admin ownership, and module-lesson course consistency.

-- ---------------------------------------------------------------------------
-- 1. TABLE: course_modules
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.course_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id bigint NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  sequence integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'archived')),
  unlock_type text NOT NULL DEFAULT 'immediate' CHECK (unlock_type IN ('immediate', 'sequential', 'date', 'score_threshold')),
  unlock_after_days integer DEFAULT NULL,
  unlock_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Indices for fast curriculum queries and tenant isolation
CREATE INDEX IF NOT EXISTS idx_course_modules_course_id ON public.course_modules(course_id);
CREATE INDEX IF NOT EXISTS idx_course_modules_tenant_id ON public.course_modules(tenant_id);
CREATE INDEX IF NOT EXISTS idx_course_modules_sequence ON public.course_modules(course_id, sequence);

-- ---------------------------------------------------------------------------
-- 2. ALTER LESSONS: Add optional module_id foreign key
-- ---------------------------------------------------------------------------

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS module_id uuid REFERENCES public.course_modules(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_lessons_module_id ON public.lessons(module_id);

-- ---------------------------------------------------------------------------
-- 3. CONSISTENCY CONSTRAINTS & TRIGGERS
-- ---------------------------------------------------------------------------

-- Function to verify that when a lesson is assigned to a module,
-- the module's course_id and tenant_id strictly match the lesson's course_id and tenant_id.
CREATE OR REPLACE FUNCTION public.check_lesson_module_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_mod_course_id bigint;
  v_mod_tenant_id uuid;
BEGIN
  IF NEW.module_id IS NOT NULL THEN
    SELECT course_id, tenant_id INTO v_mod_course_id, v_mod_tenant_id
    FROM public.course_modules
    WHERE id = NEW.module_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced module % does not exist', NEW.module_id;
    END IF;

    IF v_mod_course_id <> NEW.course_id THEN
      RAISE EXCEPTION 'Integrity violation: Lesson course_id (%) does not match module course_id (%)', NEW.course_id, v_mod_course_id;
    END IF;

    IF v_mod_tenant_id <> NEW.tenant_id THEN
      RAISE EXCEPTION 'Tenant boundary violation: Lesson tenant_id (%) does not match module tenant_id (%)', NEW.tenant_id, v_mod_tenant_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lesson_module_consistency ON public.lessons;
CREATE TRIGGER trg_lesson_module_consistency
  BEFORE INSERT OR UPDATE OF module_id, course_id, tenant_id ON public.lessons
  FOR EACH ROW
  EXECUTE FUNCTION public.check_lesson_module_consistency();

-- Function to prevent changing course_id or tenant_id of a module that already contains lessons
CREATE OR REPLACE FUNCTION public.check_module_lessons_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  IF (OLD.course_id IS DISTINCT FROM NEW.course_id) OR (OLD.tenant_id IS DISTINCT FROM NEW.tenant_id) THEN
    IF EXISTS (SELECT 1 FROM public.lessons WHERE module_id = NEW.id) THEN
      RAISE EXCEPTION 'Cannot modify course_id or tenant_id of module % because it has linked lessons', NEW.id;
    END IF;
  END IF;

  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_module_lessons_consistency ON public.course_modules;
CREATE TRIGGER trg_module_lessons_consistency
  BEFORE UPDATE ON public.course_modules
  FOR EACH ROW
  EXECUTE FUNCTION public.check_module_lessons_consistency();

-- ---------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY ON course_modules
-- ---------------------------------------------------------------------------

ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;

-- SELECT Policy:
-- - Tenant admins and Super Admins can view all modules in the tenant.
-- - Course authors can view all modules for their courses in their tenant.
-- - Students/learners/visitors can view published modules of published courses in the active tenant.
DROP POLICY IF EXISTS "Users can view course modules" ON public.course_modules;
CREATE POLICY "Users can view course modules"
  ON public.course_modules FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND (
      -- Tenant admin or Super Admin
      ((SELECT public.get_tenant_role()) = 'admin' OR (SELECT public.is_super_admin()))
      -- Course Author
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.course_id = course_modules.course_id
          AND c.author_id = (SELECT auth.uid())
          AND c.tenant_id = course_modules.tenant_id
      )
      -- Published course & published module
      OR (
        status = 'published'
        AND EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.course_id = course_modules.course_id
            AND c.status = 'published'
            AND c.tenant_id = course_modules.tenant_id
        )
      )
    )
  );

-- INSERT Policy:
-- Only course author, tenant admin, or Super Admin can create modules
DROP POLICY IF EXISTS "Authors and admins can insert course modules" ON public.course_modules;
CREATE POLICY "Authors and admins can insert course modules"
  ON public.course_modules FOR INSERT TO authenticated
  WITH CHECK (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = course_modules.course_id
        AND c.tenant_id = course_modules.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- UPDATE Policy:
-- Only course author, tenant admin, or Super Admin can update modules
DROP POLICY IF EXISTS "Authors and admins can update course modules" ON public.course_modules;
CREATE POLICY "Authors and admins can update course modules"
  ON public.course_modules FOR UPDATE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = course_modules.course_id
        AND c.tenant_id = course_modules.tenant_id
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
      WHERE c.course_id = course_modules.course_id
        AND c.tenant_id = course_modules.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- DELETE Policy:
-- Only course author, tenant admin, or Super Admin can delete modules
DROP POLICY IF EXISTS "Authors and admins can delete course modules" ON public.course_modules;
CREATE POLICY "Authors and admins can delete course modules"
  ON public.course_modules FOR DELETE TO authenticated
  USING (
    tenant_id = (SELECT public.get_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.course_id = course_modules.course_id
        AND c.tenant_id = course_modules.tenant_id
        AND (
          c.author_id = (SELECT auth.uid())
          OR (SELECT public.get_tenant_role()) = 'admin'
          OR (SELECT public.is_super_admin())
        )
    )
  );

-- ---------------------------------------------------------------------------
-- 5. SAFE IDEMPOTENT BACKFILL
-- ---------------------------------------------------------------------------
-- For any existing courses with lessons where module_id IS NULL:
-- Create a default module 'General' (if no module exists for the course yet)
-- and associate all unassigned lessons to it, preserving lesson sequence and progress.

DO $$
DECLARE
  r RECORD;
  v_module_id uuid;
BEGIN
  FOR r IN
    SELECT DISTINCT l.course_id, l.tenant_id
    FROM public.lessons l
    WHERE l.module_id IS NULL AND l.course_id IS NOT NULL
  LOOP
    -- Look for existing module for this course
    SELECT id INTO v_module_id
    FROM public.course_modules
    WHERE course_id = r.course_id AND tenant_id = r.tenant_id
    ORDER BY sequence ASC, created_at ASC
    LIMIT 1;

    -- If no module exists, create default 'General' module
    IF v_module_id IS NULL THEN
      INSERT INTO public.course_modules (
        course_id,
        tenant_id,
        title,
        description,
        sequence,
        status,
        unlock_type
      ) VALUES (
        r.course_id,
        r.tenant_id,
        'General',
        'Default module for course curriculum',
        1,
        'published',
        'immediate'
      )
      RETURNING id INTO v_module_id;
    END IF;

    -- Link unassigned lessons of this course to the module
    UPDATE public.lessons
    SET module_id = v_module_id
    WHERE course_id = r.course_id
      AND tenant_id = r.tenant_id
      AND module_id IS NULL;
  END LOOP;
END;
$$;
