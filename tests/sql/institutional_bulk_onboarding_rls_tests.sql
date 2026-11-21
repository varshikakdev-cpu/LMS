-- ============================================================================
-- SQL Test: tests/sql/institutional_bulk_onboarding_rls_tests.sql
-- Description: Milestone 5 Slice 5.5 — Real PostgreSQL RLS & Isolation Tests
-- ============================================================================

BEGIN;

-- Setup test tenants
INSERT INTO public.tenants (id, name, slug, seat_quota)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'Test College Alpha', 'college-alpha', 20),
  ('22222222-2222-2222-2222-222222222222', 'Test Academy Beta', 'academy-beta', 30)
ON CONFLICT (id) DO UPDATE SET seat_quota = EXCLUDED.seat_quota;

-- Setup test users
INSERT INTO auth.users (id, email)
VALUES
  ('a1111111-0000-0000-0000-000000000001', 'admin_alpha@college.edu'),
  ('a2222222-0000-0000-0000-000000000002', 'admin_beta@academy.edu'),
  ('b1111111-0000-0000-0000-000000000003', 'student_alpha@college.edu')
ON CONFLICT (id) DO NOTHING;

-- Setup memberships
INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'a1111111-0000-0000-0000-000000000001', 'admin', 'active'),
  ('22222222-2222-2222-2222-222222222222', 'a2222222-0000-0000-0000-000000000002', 'admin', 'active'),
  ('11111111-1111-1111-1111-111111111111', 'b1111111-0000-0000-0000-000000000003', 'student', 'active')
ON CONFLICT (tenant_id, user_id) DO NOTHING;

-- Setup test course for Alpha
INSERT INTO public.courses (course_id, tenant_id, title)
VALUES
  (98765, '11111111-1111-1111-1111-111111111111', 'Data Structures 101')
ON CONFLICT (course_id) DO NOTHING;

-- 1. Test Cohort Creation by Admin Alpha
INSERT INTO public.tenant_cohorts (id, tenant_id, name, code, created_by)
VALUES
  ('c1111111-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Cohort Alpha 1', 'ALPHA-1', 'a1111111-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

-- Add Student Alpha to Cohort Alpha 1
INSERT INTO public.tenant_cohort_members (cohort_id, tenant_id, user_id, student_identifier, added_by)
VALUES
  ('c1111111-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'b1111111-0000-0000-0000-000000000003', '009876', 'a1111111-0000-0000-0000-000000000001')
ON CONFLICT (cohort_id, user_id) DO NOTHING;

-- 2. Test Group Course Assignment RPC
SELECT * FROM public.assign_course_to_cohort_members(
  '11111111-1111-1111-1111-111111111111'::uuid,
  'c1111111-0000-0000-0000-000000000001'::uuid,
  98765,
  'a1111111-0000-0000-0000-000000000001'::uuid
);

-- Assert entitlement was created
DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
  FROM public.entitlements
  WHERE user_id = 'b1111111-0000-0000-0000-000000000003'
    AND course_id = 98765
    AND source_type = 'admin_grant'
    AND status = 'active';

  IF v_count != 1 THEN
    RAISE EXCEPTION 'RLS_TEST_FAILED: Expected 1 active admin_grant entitlement, found %', v_count;
  END IF;
  RAISE NOTICE 'RLS_TEST_PASSED: admin_grant entitlement verified';
END $$;

-- 3. Test Idempotency: Re-running group assignment should yield already_enrolled_count = 1
SELECT * FROM public.assign_course_to_cohort_members(
  '11111111-1111-1111-1111-111111111111'::uuid,
  'c1111111-0000-0000-0000-000000000001'::uuid,
  98765,
  'a1111111-0000-0000-0000-000000000001'::uuid
);

-- 4. Test Cross-Tenant Course Assignment Rejection
DO $$
BEGIN
  BEGIN
    PERFORM public.assign_course_to_cohort_members(
      '22222222-2222-2222-2222-222222222222'::uuid, -- Academy Beta attempts to assign Alpha course
      'c1111111-0000-0000-0000-000000000001'::uuid,
      98765,
      'a2222222-0000-0000-0000-000000000002'::uuid
    );
    RAISE EXCEPTION 'RLS_TEST_FAILED: Foreign course assignment should have been rejected!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE '%course_not_found_or_unauthorized%' THEN
      RAISE NOTICE 'RLS_TEST_PASSED: Foreign course assignment rejected correctly with error: %', SQLERRM;
    ELSE
      RAISE EXCEPTION 'RLS_TEST_FAILED: Unexpected error: %', SQLERRM;
    END IF;
  END;
END $$;

-- 5. Test RLS as Admin Beta (should not see Alpha cohorts)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub": "a2222222-0000-0000-0000-000000000002", "role": "authenticated"}';

DO $$
DECLARE
  v_visible_cohorts integer;
BEGIN
  SELECT count(*) INTO v_visible_cohorts
  FROM public.tenant_cohorts
  WHERE id = 'c1111111-0000-0000-0000-000000000001';

  IF v_visible_cohorts != 0 THEN
    RAISE EXCEPTION 'RLS_TEST_FAILED: Admin Beta should see 0 Alpha cohorts, saw %', v_visible_cohorts;
  END IF;
  RAISE NOTICE 'RLS_TEST_PASSED: Cross-tenant cohort isolation verified (0 rows visible to Tenant Beta)';
END $$;

RESET ROLE;

ROLLBACK;
