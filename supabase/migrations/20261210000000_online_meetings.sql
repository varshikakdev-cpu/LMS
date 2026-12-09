-- Scheduled Online Meetings:
-- 1) admin_teacher: Admin fixes/schedules instruction & review meets for teachers (or teacher requests instruction).
-- 2) teacher_student: Teachers schedule live classes / office hours for students enrolled in a course.
CREATE TABLE IF NOT EXISTS public.online_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  meeting_type text NOT NULL CHECK (meeting_type IN ('admin_teacher', 'teacher_student')),
  title text NOT NULL,
  description text,
  course_id bigint REFERENCES public.courses(course_id) ON DELETE CASCADE,
  host_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  scheduled_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 45 CHECK (duration_minutes >= 10 AND duration_minutes <= 480),
  provider text NOT NULL DEFAULT 'builtin' CHECK (provider IN ('builtin', 'google_meet', 'zoom', 'custom')),
  meeting_url text,
  room_code text NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('requested', 'scheduled', 'live', 'completed', 'cancelled')),
  admin_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_online_meetings_tenant_type_time
  ON public.online_meetings (tenant_id, meeting_type, scheduled_at ASC);

CREATE INDEX IF NOT EXISTS idx_online_meetings_course_time
  ON public.online_meetings (tenant_id, course_id, scheduled_at ASC)
  WHERE course_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_online_meetings_target_user
  ON public.online_meetings (tenant_id, target_user_id)
  WHERE target_user_id IS NOT NULL;

ALTER TABLE public.online_meetings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant staff can manage all tenant meetings" ON public.online_meetings;
CREATE POLICY "Tenant staff can manage all tenant meetings"
  ON public.online_meetings
  FOR ALL
  TO authenticated
  USING (
    tenant_id = public.get_tenant_id()
    AND (SELECT public.is_tenant_staff())
  )
  WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND (SELECT public.is_tenant_staff())
  );

DROP POLICY IF EXISTS "Teachers can view their own admin instruction meets" ON public.online_meetings;
CREATE POLICY "Teachers can view their own admin instruction meets"
  ON public.online_meetings
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = public.get_tenant_id()
    AND meeting_type = 'admin_teacher'
    AND (
      target_user_id = (SELECT auth.uid())
      OR requested_by = (SELECT auth.uid())
      OR host_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Enrolled students can view course meetings" ON public.online_meetings;
CREATE POLICY "Enrolled students can view course meetings"
  ON public.online_meetings
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = public.get_tenant_id()
    AND meeting_type = 'teacher_student'
    AND course_id IS NOT NULL
    AND status IN ('scheduled', 'live', 'completed')
    AND public.has_course_access((SELECT auth.uid()), course_id::integer)
  );

GRANT ALL ON TABLE public.online_meetings TO authenticated;
GRANT ALL ON TABLE public.online_meetings TO service_role;
