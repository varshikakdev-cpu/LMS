-- ============================================================================
-- SQL Test: tests/sql/concurrent_seat_quota_tests.sql
-- Description: Milestone 5 Slice 5.5 — Concurrent Seat Quota, Invitations & SSO JIT Verification
-- ============================================================================

BEGIN;

-- 1. Setup test tenant with strict quota of 3 seats
INSERT INTO public.tenants (id, name, slug, seat_quota)
VALUES ('33333333-3333-3333-3333-333333333333', 'Concurrent Test Academy', 'concurrent-academy', 3)
ON CONFLICT (id) DO UPDATE SET seat_quota = 3;

-- Setup test users with valid hex UUIDs
INSERT INTO auth.users (id, email)
VALUES
  ('33333333-0000-0000-0000-000000000001', 'admin_concurrent@academy.edu'),
  ('33333333-0000-0000-0000-000000000002', 'active2@academy.edu'),
  ('33333333-0000-0000-0000-000000000003', 'sso_jit@academy.edu'),
  ('33333333-0000-0000-0000-000000000004', 'overflow@academy.edu')
ON CONFLICT (id) DO NOTHING;

-- 2. Populate 2 active members (Capacity: 2 / 3)
INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
VALUES
  ('33333333-3333-3333-3333-333333333333', '33333333-0000-0000-0000-000000000001', 'admin', 'active'),
  ('33333333-3333-3333-3333-333333333333', '33333333-0000-0000-0000-000000000002', 'student', 'active')
ON CONFLICT (tenant_id, user_id) DO UPDATE SET status = 'active';

-- 3. Populate 1 pending invitation (Capacity: 3 / 3 -> AT LIMIT)
INSERT INTO public.tenant_invitations (id, tenant_id, email, role, status, invited_by)
VALUES (
  '33333333-1111-0000-0000-000000000001',
  '33333333-3333-3333-3333-333333333333',
  'pending_invite@academy.edu',
  'student',
  'pending',
  '33333333-0000-0000-0000-000000000001'
)
ON CONFLICT (id) DO NOTHING;

-- 4. Test: Additional Invitation when at capacity must be rejected by trigger
DO $$
BEGIN
  BEGIN
    INSERT INTO public.tenant_invitations (tenant_id, email, role, status, invited_by)
    VALUES (
      '33333333-3333-3333-3333-333333333333',
      'overflow_invite@academy.edu',
      'student',
      'pending',
      '33333333-0000-0000-0000-000000000001'
    );
    RAISE EXCEPTION 'TEST_FAILED: Overflow invitation should have been rejected by seat quota trigger!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '54000' OR SQLERRM LIKE '%seat_quota_exceeded%' THEN
      RAISE NOTICE 'CONCURRENCY_TEST_PASSED: Overflow invitation correctly blocked by seat quota trigger (SQLSTATE %)', SQLSTATE;
    ELSE
      RAISE EXCEPTION 'TEST_FAILED: Unexpected error on overflow invitation: % (SQLSTATE %)', SQLERRM, SQLSTATE;
    END IF;
  END;
END $$;

-- 5. Test: Concurrent SSO JIT Provisioning when at capacity must be rejected by trigger
DO $$
BEGIN
  BEGIN
    INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
    VALUES (
      '33333333-3333-3333-3333-333333333333',
      '33333333-0000-0000-0000-000000000003',
      'student',
      'active'
    );
    RAISE EXCEPTION 'TEST_FAILED: SSO JIT provisioning should have been blocked when tenant is at seat capacity!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '54000' OR SQLERRM LIKE '%seat_quota_exceeded%' THEN
      RAISE NOTICE 'CONCURRENCY_TEST_PASSED: SSO JIT provisioning correctly blocked when tenant is at seat capacity (SQLSTATE %)', SQLSTATE;
    ELSE
      RAISE EXCEPTION 'TEST_FAILED: Unexpected error on SSO JIT provisioning: % (SQLSTATE %)', SQLERRM, SQLSTATE;
    END IF;
  END;
END $$;

-- 6. Free up a seat by revoking/deleting the pending invitation (Capacity: 2 / 3 -> 1 AVAILABLE)
DELETE FROM public.tenant_invitations
WHERE id = '33333333-1111-0000-0000-000000000001';

-- 7. Test: SSO JIT Provisioning now succeeds to take the freed seat (Capacity: 3 / 3)
INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
VALUES (
  '33333333-3333-3333-3333-333333333333',
  '33333333-0000-0000-0000-000000000003',
  'student',
  'active'
);

DO $$
BEGIN
  RAISE NOTICE 'CONCURRENCY_TEST_PASSED: SSO JIT provisioning successfully took the released seat';
END $$;

-- 8. Test: Now that tenant is back at 3/3, CSV import invitation must be blocked again
DO $$
BEGIN
  BEGIN
    INSERT INTO public.tenant_invitations (tenant_id, email, role, status, invited_by)
    VALUES (
      '33333333-3333-3333-3333-333333333333',
      'csv_second_attempt@academy.edu',
      'student',
      'pending',
      '33333333-0000-0000-0000-000000000001'
    );
    RAISE EXCEPTION 'TEST_FAILED: CSV invitation should have been blocked when capacity was reclaimed by SSO!';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '54000' OR SQLERRM LIKE '%seat_quota_exceeded%' THEN
      RAISE NOTICE 'CONCURRENCY_TEST_PASSED: Post-SSO invitation blocked correctly (SQLSTATE %)', SQLSTATE;
    ELSE
      RAISE EXCEPTION 'TEST_FAILED: Unexpected error: % (SQLSTATE %)', SQLERRM, SQLSTATE;
    END IF;
  END;
END $$;

ROLLBACK;
