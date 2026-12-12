-- Education CRM (Student Enquiries & Admissions Pipeline) + Live Class Attendance

CREATE TABLE IF NOT EXISTS public.education_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text,
  course_id bigint REFERENCES public.courses(course_id) ON DELETE SET NULL,
  stage text NOT NULL DEFAULT 'new_enquiry' CHECK (
    stage IN (
      'new_enquiry',
      'contacted',
      'interested',
      'counselling',
      'admission_pending',
      'enrolled',
      'archived'
    )
  ),
  source text NOT NULL DEFAULT 'website',
  counselling_at timestamptz,
  follow_up_at timestamptz,
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_education_leads_tenant_stage_created
  ON public.education_leads (tenant_id, stage, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_education_leads_tenant_followup
  ON public.education_leads (tenant_id, follow_up_at)
  WHERE follow_up_at IS NOT NULL;

ALTER TABLE public.education_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant staff can manage education leads" ON public.education_leads;
CREATE POLICY "Tenant staff can manage education leads"
  ON public.education_leads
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

GRANT ALL ON TABLE public.education_leads TO authenticated;
GRANT ALL ON TABLE public.education_leads TO service_role;

-- Live Class Attendance
CREATE TABLE IF NOT EXISTS public.meeting_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  meeting_id uuid NOT NULL REFERENCES public.online_meetings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (meeting_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_meeting_attendance_meeting
  ON public.meeting_attendance (tenant_id, meeting_id);

ALTER TABLE public.meeting_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant staff can view meeting attendance" ON public.meeting_attendance;
CREATE POLICY "Tenant staff can view meeting attendance"
  ON public.meeting_attendance
  FOR SELECT
  TO authenticated
  USING (
    tenant_id = public.get_tenant_id()
    AND (SELECT public.is_tenant_staff())
  );

DROP POLICY IF EXISTS "Users can record own meeting attendance" ON public.meeting_attendance;
CREATE POLICY "Users can record own meeting attendance"
  ON public.meeting_attendance
  FOR INSERT
  TO authenticated
  WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND user_id = (SELECT auth.uid())
  );

GRANT ALL ON TABLE public.meeting_attendance TO authenticated;
GRANT ALL ON TABLE public.meeting_attendance TO service_role;
