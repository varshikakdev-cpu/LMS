-- ============================================================================
-- Rollback: 20261130000000_institutional_bulk_onboarding_and_cohorts.down.sql
-- Description: Revert Milestone 5 Slice 5.5 Bulk Onboarding & Cohorts Migration
-- ============================================================================

DROP FUNCTION IF EXISTS public.assign_course_to_cohort_members(uuid, uuid, integer, uuid);

DROP TABLE IF EXISTS public.institutional_import_rows CASCADE;
DROP TABLE IF EXISTS public.institutional_import_jobs CASCADE;
DROP TABLE IF EXISTS public.tenant_cohort_courses CASCADE;
DROP TABLE IF EXISTS public.tenant_cohort_instructors CASCADE;
DROP TABLE IF EXISTS public.tenant_cohort_members CASCADE;
DROP TABLE IF EXISTS public.tenant_cohorts CASCADE;
