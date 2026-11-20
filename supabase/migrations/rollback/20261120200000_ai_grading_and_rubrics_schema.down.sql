-- Rollback Milestone 3 Slice 3.3: AI-Assisted Grading, Rubric Engine & Instructor Review Schema

DROP TABLE IF EXISTS public.grading_audit_logs CASCADE;
DROP TABLE IF EXISTS public.submission_ai_evaluations CASCADE;
DROP TABLE IF EXISTS public.rubric_versions CASCADE;
DROP TABLE IF EXISTS public.rubrics CASCADE;
