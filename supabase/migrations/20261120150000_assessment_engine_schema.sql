-- Milestone 3 Slice 3.1: Assessment & Examination Engine Schema
-- Extends exams for curriculum hierarchy, introduces question banks,
-- creates authoritative exam_attempts lifecycle, and supports multi-select / short-answer question types.

-- 1. Expand question_type check constraint on exam_questions
ALTER TABLE public.exam_questions DROP CONSTRAINT IF EXISTS exam_questions_question_type_check;
ALTER TABLE public.exam_questions ADD CONSTRAINT exam_questions_question_type_check
    CHECK (question_type IN ('true_false', 'multiple_choice', 'multi_select', 'short_answer', 'free_text'));

-- 2. Add modular curriculum and attempt rules to exams
ALTER TABLE public.exams
    ADD COLUMN IF NOT EXISTS module_id UUID REFERENCES public.course_modules(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS max_attempts INTEGER DEFAULT 1 CHECK (max_attempts IS NULL OR max_attempts >= 1),
    ADD COLUMN IF NOT EXISTS passing_score_percentage NUMERIC(5, 2) DEFAULT 70.00 CHECK (passing_score_percentage >= 0 AND passing_score_percentage <= 100),
    ADD COLUMN IF NOT EXISTS shuffle_questions BOOLEAN DEFAULT false,
    ADD COLUMN IF NOT EXISTS shuffle_options BOOLEAN DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_exams_module_id ON public.exams(module_id);
CREATE INDEX IF NOT EXISTS idx_exams_course_status ON public.exams(course_id, status);

-- 3. Create question_banks table
CREATE TABLE IF NOT EXISTS public.question_banks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    course_id BIGINT REFERENCES public.courses(course_id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_question_banks_tenant_course ON public.question_banks(tenant_id, course_id);

-- 4. Create question_bank_items table
CREATE TABLE IF NOT EXISTS public.question_bank_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bank_id UUID NOT NULL REFERENCES public.question_banks(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    question_text TEXT NOT NULL,
    question_type TEXT NOT NULL CHECK (question_type IN ('true_false', 'multiple_choice', 'multi_select', 'short_answer', 'free_text')),
    points_possible INTEGER NOT NULL DEFAULT 10 CHECK (points_possible >= 0),
    options JSONB DEFAULT '[]'::jsonb,
    correct_answer TEXT,
    grading_rubric TEXT,
    ai_grading_criteria TEXT,
    expected_keywords TEXT[] DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_question_bank_items_bank ON public.question_bank_items(bank_id, tenant_id);

-- 5. Create authoritative exam_attempts table
CREATE TABLE IF NOT EXISTS public.exam_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    exam_id INTEGER NOT NULL REFERENCES public.exams(exam_id) ON DELETE CASCADE,
    student_id UUID NOT NULL,
    attempt_number INTEGER NOT NULL DEFAULT 1,
    started_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    expires_at TIMESTAMPTZ NOT NULL,
    submitted_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'timed_out', 'abandoned')),
    saved_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    score NUMERIC(5, 2),
    points_earned NUMERIC(6, 2),
    points_possible NUMERIC(6, 2),
    passed BOOLEAN,
    feedback JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_exam_student_attempt UNIQUE (exam_id, student_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_student ON public.exam_attempts(exam_id, student_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_tenant_student ON public.exam_attempts(tenant_id, student_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_status ON public.exam_attempts(status);

-- 6. Enable Row-Level Security
ALTER TABLE public.question_banks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_bank_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;

-- Question Banks RLS (Staff only - protected from student inspection)
CREATE POLICY "question_banks_staff_select"
ON public.question_banks FOR SELECT TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);

CREATE POLICY "question_banks_staff_all"
ON public.question_banks FOR ALL TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
)
WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);

-- Question Bank Items RLS (Staff only - prevents answer key leaks)
CREATE POLICY "question_bank_items_staff_select"
ON public.question_bank_items FOR SELECT TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);

CREATE POLICY "question_bank_items_staff_all"
ON public.question_bank_items FOR ALL TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
)
WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND public.get_tenant_role() IN ('teacher', 'admin')
);

-- Exam Attempts RLS
-- Students view own attempts; instructors/admins view all in tenant
CREATE POLICY "exam_attempts_select"
ON public.exam_attempts FOR SELECT TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND (
        student_id = auth.uid()
        OR public.get_tenant_role() IN ('teacher', 'admin')
    )
);

-- Students can insert their own attempts (via server action / authenticated client)
CREATE POLICY "exam_attempts_insert"
ON public.exam_attempts FOR INSERT TO authenticated
WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND student_id = auth.uid()
);

-- Students can update their own in_progress attempts (autosaving answers)
CREATE POLICY "exam_attempts_update"
ON public.exam_attempts FOR UPDATE TO authenticated
USING (
    tenant_id = public.get_tenant_id()
    AND (
        (student_id = auth.uid() AND status = 'in_progress')
        OR public.get_tenant_role() IN ('teacher', 'admin')
    )
)
WITH CHECK (
    tenant_id = public.get_tenant_id()
    AND (
        student_id = auth.uid()
        OR public.get_tenant_role() IN ('teacher', 'admin')
    )
);
