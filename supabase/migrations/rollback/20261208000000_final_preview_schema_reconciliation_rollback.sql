-- Rollback for 20261208000000_final_preview_schema_reconciliation.sql
DROP POLICY IF EXISTS "Public can view course rating aggregates" ON public.course_rating_aggregates;
DROP TABLE IF EXISTS public.course_rating_aggregates CASCADE;
DROP TABLE IF EXISTS public.review_moderation_logs CASCADE;
DROP TABLE IF EXISTS public.review_abuse_reports CASCADE;
DROP TABLE IF EXISTS public.review_edit_history CASCADE;
DROP TABLE IF EXISTS public.credential_audit_events CASCADE;
DROP TABLE IF EXISTS public.credential_status_entries CASCADE;
DROP TABLE IF EXISTS public.grading_audit_logs CASCADE;
DROP TABLE IF EXISTS public.submission_ai_evaluations CASCADE;
DROP TABLE IF EXISTS public.rubric_versions CASCADE;
DROP TABLE IF EXISTS public.rubrics CASCADE;
DROP TABLE IF EXISTS public.exam_attempts CASCADE;
DROP TABLE IF EXISTS public.question_bank_items CASCADE;
DROP TABLE IF EXISTS public.question_banks CASCADE;
