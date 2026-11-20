-- Rollback Milestone 3 Slice 3.2: Interactive Coding Labs & Secure Code Evaluation Schema

DROP INDEX IF EXISTS public.idx_exercises_course_module;
DROP INDEX IF EXISTS public.idx_exercises_module_id;

ALTER TABLE public.exercises
    DROP COLUMN IF EXISTS visible_tests,
    DROP COLUMN IF EXISTS starter_files,
    DROP COLUMN IF EXISTS max_attempts,
    DROP COLUMN IF EXISTS passing_score,
    DROP COLUMN IF EXISTS runtime_template,
    DROP COLUMN IF EXISTS module_id;
