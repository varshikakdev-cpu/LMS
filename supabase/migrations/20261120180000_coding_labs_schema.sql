-- Milestone 3 Slice 3.2: Interactive Coding Labs & Secure Code Evaluation Schema
-- Extends exercises for curriculum hierarchy, introduces multi-runtime template configuration,
-- starter file definitions, visible test suites, attempt limits, and passing thresholds.

-- 1. Add curriculum hierarchy, runtime templates, test suites, and attempt controls to exercises
ALTER TABLE public.exercises
    ADD COLUMN IF NOT EXISTS module_id UUID REFERENCES public.course_modules(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS runtime_template TEXT DEFAULT 'react' CHECK (runtime_template IN ('react', 'react-ts', 'vanilla', 'vanilla-ts', 'node')),
    ADD COLUMN IF NOT EXISTS passing_score INTEGER DEFAULT 70 CHECK (passing_score >= 0 AND passing_score <= 100),
    ADD COLUMN IF NOT EXISTS max_attempts INTEGER DEFAULT NULL CHECK (max_attempts IS NULL OR max_attempts >= 1),
    ADD COLUMN IF NOT EXISTS starter_files JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS visible_tests JSONB DEFAULT '[]'::jsonb;

-- 2. Performance indexes for curriculum queries
CREATE INDEX IF NOT EXISTS idx_exercises_module_id ON public.exercises(module_id);
CREATE INDEX IF NOT EXISTS idx_exercises_course_module ON public.exercises(course_id, module_id);

-- 3. Backfill starter_files from existing exercise_files where available
UPDATE public.exercises e
SET starter_files = sub.files
FROM (
    SELECT 
        exercise_id, 
        jsonb_object_agg(file_path, content) AS files
    FROM public.exercise_files
    GROUP BY exercise_id
) sub
WHERE e.id = sub.exercise_id
  AND (e.starter_files IS NULL OR e.starter_files = '{}'::jsonb);
