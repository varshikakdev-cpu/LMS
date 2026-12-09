-- Milestone 3 Slice 3.3: AI-Assisted Grading, Rubric Engine & Instructor Review Schema
-- Introduces versioned rubrics, rubric version snapshots, submission AI evaluations, and grading audit trails.

-- 1. Create rubrics table
CREATE TABLE IF NOT EXISTS public.rubrics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    course_id BIGINT REFERENCES public.courses(course_id) ON DELETE CASCADE,
    exercise_id BIGINT REFERENCES public.exercises(id) ON DELETE SET NULL,
    exam_id INTEGER REFERENCES public.exams(exam_id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
    grading_policy TEXT NOT NULL DEFAULT 'auto_approve' CHECK (grading_policy IN ('auto_approve', 'require_review', 'threshold_review')),
    criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_max_points INTEGER NOT NULL DEFAULT 100 CHECK (total_max_points > 0),
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_rubrics_tenant_course ON public.rubrics(tenant_id, course_id);
CREATE INDEX IF NOT EXISTS idx_rubrics_exercise ON public.rubrics(exercise_id);
CREATE INDEX IF NOT EXISTS idx_rubrics_exam ON public.rubrics(exam_id);

-- 2. Create immutable rubric_versions table for historical submission audit
CREATE TABLE IF NOT EXISTS public.rubric_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rubric_id UUID NOT NULL REFERENCES public.rubrics(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    criteria JSONB NOT NULL,
    total_max_points INTEGER NOT NULL,
    grading_policy TEXT NOT NULL,
    published_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    published_by UUID NOT NULL,
    audit_note TEXT,
    CONSTRAINT uq_rubric_version UNIQUE (rubric_id, version)
);

CREATE INDEX IF NOT EXISTS idx_rubric_versions_lookup ON public.rubric_versions(rubric_id, version);

-- 3. Create submission_ai_evaluations table
CREATE TABLE IF NOT EXISTS public.submission_ai_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    exercise_id BIGINT REFERENCES public.exercises(id) ON DELETE CASCADE,
    exam_id INTEGER REFERENCES public.exams(exam_id) ON DELETE CASCADE,
    attempt_id UUID,
    student_id UUID NOT NULL,
    rubric_id UUID REFERENCES public.rubrics(id) ON DELETE SET NULL,
    rubric_version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending_evaluation' CHECK (status IN (
        'pending_evaluation',
        'ai_evaluation_in_progress',
        'ai_feedback_ready',
        'instructor_review_required',
        'approved_grade',
        'instructor_adjusted_grade',
        'rejected_evaluation',
        'reassessment_requested',
        'finalized_grade'
    )),
    proposed_score NUMERIC(5, 2),
    final_score NUMERIC(5, 2),
    passed BOOLEAN,
    confidence_score NUMERIC(4, 3),
    criterion_scores JSONB NOT NULL DEFAULT '[]'::jsonb,
    overall_feedback TEXT,
    strengths TEXT[] DEFAULT '{}',
    improvements TEXT[] DEFAULT '{}',
    model_id TEXT,
    provider_id TEXT,
    prompt_tokens INTEGER,
    completion_tokens INTEGER,
    teacher_reviewer_id UUID,
    reviewed_at TIMESTAMPTZ,
    teacher_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_sub_ai_eval_tenant_student ON public.submission_ai_evaluations(tenant_id, student_id);
CREATE INDEX IF NOT EXISTS idx_sub_ai_eval_status ON public.submission_ai_evaluations(status);
CREATE INDEX IF NOT EXISTS idx_sub_ai_eval_exercise ON public.submission_ai_evaluations(exercise_id, student_id);

-- 4. Create grading_audit_logs table
CREATE TABLE IF NOT EXISTS public.grading_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    evaluation_id UUID NOT NULL REFERENCES public.submission_ai_evaluations(id) ON DELETE CASCADE,
    actor_id UUID NOT NULL,
    action TEXT NOT NULL,
    previous_status TEXT,
    new_status TEXT,
    previous_score NUMERIC(5, 2),
    new_score NUMERIC(5, 2),
    justification TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_grading_audit_eval ON public.grading_audit_logs(evaluation_id);
CREATE INDEX IF NOT EXISTS idx_grading_audit_tenant_actor ON public.grading_audit_logs(tenant_id, actor_id);

-- 5. Enable Row-Level Security
ALTER TABLE public.rubrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rubric_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_ai_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grading_audit_logs ENABLE ROW LEVEL SECURITY;

-- Rubrics RLS (Staff only)
CREATE POLICY "rubrics_staff_all"
ON public.rubrics FOR ALL TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
)
WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);

-- Rubric Versions RLS (Staff only)
CREATE POLICY "rubric_versions_staff_select"
ON public.rubric_versions FOR SELECT TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);

-- Submission AI Evaluations RLS
CREATE POLICY "sub_ai_eval_staff_all"
ON public.submission_ai_evaluations FOR ALL TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
)
WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);

CREATE POLICY "sub_ai_eval_student_select"
ON public.submission_ai_evaluations FOR SELECT TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND student_id = auth.uid()
    AND status IN ('ai_feedback_ready', 'approved_grade', 'instructor_adjusted_grade', 'finalized_grade')
);

-- Grading Audit Logs RLS (Staff only)
CREATE POLICY "grading_audit_staff_select"
ON public.grading_audit_logs FOR SELECT TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);
