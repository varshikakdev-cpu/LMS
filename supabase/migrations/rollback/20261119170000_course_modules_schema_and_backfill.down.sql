-- Rollback migration: Revert course_modules hierarchy
-- Milestone 2, Slice 2.1

DROP TRIGGER IF EXISTS trg_lesson_module_consistency ON public.lessons;
DROP FUNCTION IF EXISTS public.check_lesson_module_consistency();

DROP TRIGGER IF EXISTS trg_module_lessons_consistency ON public.course_modules;
DROP FUNCTION IF EXISTS public.check_module_lessons_consistency();

ALTER TABLE public.lessons DROP COLUMN IF EXISTS module_id;

DROP POLICY IF EXISTS "Users can view course modules" ON public.course_modules;
DROP POLICY IF EXISTS "Authors and admins can insert course modules" ON public.course_modules;
DROP POLICY IF EXISTS "Authors and admins can update course modules" ON public.course_modules;
DROP POLICY IF EXISTS "Authors and admins can delete course modules" ON public.course_modules;

DROP TABLE IF EXISTS public.course_modules CASCADE;
