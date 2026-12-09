-- Student study notes taken per lesson while learning inside a course.
CREATE TABLE IF NOT EXISTS public.lesson_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id bigint NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  lesson_id bigint NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  content text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_notes_unique_per_user_lesson UNIQUE (tenant_id, user_id, lesson_id)
);

CREATE INDEX IF NOT EXISTS idx_lesson_notes_user_course
  ON public.lesson_notes (tenant_id, user_id, course_id, updated_at DESC);

ALTER TABLE public.lesson_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own lesson notes" ON public.lesson_notes;
CREATE POLICY "Users can view their own lesson notes"
  ON public.lesson_notes
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND tenant_id = public.get_tenant_id()
  );

DROP POLICY IF EXISTS "Users can create their own lesson notes" ON public.lesson_notes;
CREATE POLICY "Users can create their own lesson notes"
  ON public.lesson_notes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND tenant_id = public.get_tenant_id()
    AND (
      (SELECT public.is_tenant_staff())
      OR public.has_course_access((SELECT auth.uid()), course_id::integer)
    )
  );

DROP POLICY IF EXISTS "Users can update their own lesson notes" ON public.lesson_notes;
CREATE POLICY "Users can update their own lesson notes"
  ON public.lesson_notes
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND tenant_id = public.get_tenant_id()
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND tenant_id = public.get_tenant_id()
  );

DROP POLICY IF EXISTS "Users can delete their own lesson notes" ON public.lesson_notes;
CREATE POLICY "Users can delete their own lesson notes"
  ON public.lesson_notes
  FOR DELETE
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND tenant_id = public.get_tenant_id()
  );

GRANT ALL ON TABLE public.lesson_notes TO authenticated;
GRANT ALL ON TABLE public.lesson_notes TO service_role;
