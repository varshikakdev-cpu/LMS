-- Milestone 3 Slice 3.1: Assessment & Examination Engine Rollback Migration

DROP POLICY IF EXISTS "exam_attempts_update" ON public.exam_attempts;
DROP POLICY IF EXISTS "exam_attempts_insert" ON public.exam_attempts;
DROP POLICY IF EXISTS "exam_attempts_select" ON public.exam_attempts;
DROP POLICY IF EXISTS "question_bank_items_staff_all" ON public.question_bank_items;
DROP POLICY IF EXISTS "question_bank_items_staff_select" ON public.question_bank_items;
DROP POLICY IF EXISTS "question_banks_staff_all" ON public.question_banks;
DROP POLICY IF EXISTS "question_banks_staff_select" ON public.question_banks;

DROP TABLE IF EXISTS public.exam_attempts CASCADE;
DROP TABLE IF EXISTS public.question_bank_items CASCADE;
DROP TABLE IF EXISTS public.question_banks CASCADE;

ALTER TABLE public.exams
    DROP COLUMN IF EXISTS module_id,
    DROP COLUMN IF EXISTS max_attempts,
    DROP COLUMN IF EXISTS passing_score_percentage,
    DROP COLUMN IF EXISTS shuffle_questions,
    DROP COLUMN IF EXISTS shuffle_options;

-- Restore original question_type check constraint
ALTER TABLE public.exam_questions DROP CONSTRAINT IF EXISTS exam_questions_question_type_check;
ALTER TABLE public.exam_questions ADD CONSTRAINT exam_questions_question_type_check
    CHECK ((question_type)::text = ANY (ARRAY['true_false'::character varying, 'multiple_choice'::character varying, 'free_text'::character varying]::text[]));
