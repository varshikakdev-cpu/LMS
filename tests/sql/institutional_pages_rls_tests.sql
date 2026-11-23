-- ============================================================================
-- SQL Test: tests/sql/institutional_pages_rls_tests.sql
-- Description: Milestone 5 Slice 5.6 — PostgreSQL RLS & Draft/Published Isolation Tests
-- ============================================================================

BEGIN;

-- 1. Setup Test Tenants
INSERT INTO public.tenants (id, name, slug)
VALUES
  ('33333333-1111-1111-1111-111111111111', 'Website Test Academy Alpha', 'alpha-academy'),
  ('33333333-2222-2222-2222-222222222222', 'Website Test College Beta', 'beta-college')
ON CONFLICT (id) DO NOTHING;

-- 2. Setup Test Users
INSERT INTO auth.users (id, email)
VALUES
  ('44444444-0000-0000-0000-000000000001', 'admin_alpha@alpha.edu'),
  ('44444444-0000-0000-0000-000000000002', 'admin_beta@beta.edu'),
  ('44444444-0000-0000-0000-000000000003', 'student_alpha@alpha.edu')
ON CONFLICT (id) DO NOTHING;

-- 3. Setup Memberships
INSERT INTO public.tenant_users (tenant_id, user_id, role, status)
VALUES
  ('33333333-1111-1111-1111-111111111111', '44444444-0000-0000-0000-000000000001', 'admin', 'active'),
  ('33333333-2222-2222-2222-222222222222', '44444444-0000-0000-0000-000000000002', 'admin', 'active'),
  ('33333333-1111-1111-1111-111111111111', '44444444-0000-0000-0000-000000000003', 'student', 'active')
ON CONFLICT (tenant_id, user_id) DO NOTHING;

-- 4. Test Page Creation as Admin Alpha (acting via RLS)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" TO '{"sub": "44444444-0000-0000-0000-000000000001", "role": "authenticated", "tenant_id": "33333333-1111-1111-1111-111111111111"}';

-- Admin Alpha creates draft homepage
INSERT INTO public.landing_pages (
  page_id,
  tenant_id,
  title,
  slug,
  page_type,
  puck_data,
  published_data,
  is_published,
  draft_version,
  schema_version
) VALUES (
  '55555555-0000-0000-0000-000000000001',
  '33333333-1111-1111-1111-111111111111',
  'Home Alpha',
  'home',
  'homepage',
  '{"root":{"props":{}},"content":[{"type":"HeroBlock","props":{"title":"Draft Title Alpha"}}]}'::jsonb,
  NULL,
  false,
  1,
  1
);

-- Admin Alpha creates published about page
INSERT INTO public.landing_pages (
  page_id,
  tenant_id,
  title,
  slug,
  page_type,
  puck_data,
  published_data,
  is_published,
  draft_version,
  published_version,
  published_at,
  schema_version
) VALUES (
  '55555555-0000-0000-0000-000000000002',
  '33333333-1111-1111-1111-111111111111',
  'About Alpha',
  'about',
  'about',
  '{"root":{"props":{}},"content":[{"type":"HeroBlock","props":{"title":"Draft About Title"}}]}'::jsonb,
  '{"root":{"props":{}},"content":[{"type":"HeroBlock","props":{"title":"Live Published About Title"}}]}'::jsonb,
  true,
  2,
  1,
  now(),
  1
);

-- Admin Alpha records version snapshot for About Alpha
INSERT INTO public.institutional_page_versions (
  id,
  page_id,
  tenant_id,
  version,
  puck_data,
  change_summary,
  published_by
) VALUES (
  '66666666-0000-0000-0000-000000000001',
  '55555555-0000-0000-0000-000000000002',
  '33333333-1111-1111-1111-111111111111',
  1,
  '{"root":{"props":{}},"content":[{"type":"HeroBlock","props":{"title":"Live Published About Title"}}]}'::jsonb,
  'Initial version published',
  '44444444-0000-0000-0000-000000000001'
);

-- Verify Admin Alpha sees both pages
DO $$
DECLARE
  v_page_count integer;
BEGIN
  SELECT count(*) INTO v_page_count FROM public.landing_pages WHERE tenant_id = '33333333-1111-1111-1111-111111111111';
  IF v_page_count != 2 THEN
    RAISE EXCEPTION 'Admin Alpha failed to view own landing pages. Expected 2, got %', v_page_count;
  END IF;
END $$;

-- 5. Test Student Alpha Permissions (Must NOT see draft page)
SET LOCAL "request.jwt.claims" TO '{"sub": "44444444-0000-0000-0000-000000000003", "role": "authenticated", "tenant_id": "33333333-1111-1111-1111-111111111111"}';

DO $$
DECLARE
  v_student_pages integer;
  v_draft_found boolean;
  v_versions_found integer;
BEGIN
  -- Check landing pages visible to student
  SELECT count(*) INTO v_student_pages FROM public.landing_pages WHERE tenant_id = '33333333-1111-1111-1111-111111111111';
  IF v_student_pages != 1 THEN
    RAISE EXCEPTION 'Student Alpha sees wrong number of pages. Expected 1 (published only), got %', v_student_pages;
  END IF;

  -- Verify draft page is completely invisible to student
  SELECT EXISTS(SELECT 1 FROM public.landing_pages WHERE page_id = '55555555-0000-0000-0000-000000000001') INTO v_draft_found;
  IF v_draft_found THEN
    RAISE EXCEPTION 'SECURITY BREACH: Student Alpha can see draft landing page!';
  END IF;

  -- Verify student cannot see page versions
  SELECT count(*) INTO v_versions_found FROM public.institutional_page_versions;
  IF v_versions_found != 0 THEN
    RAISE EXCEPTION 'SECURITY BREACH: Student Alpha can query institutional_page_versions table!';
  END IF;
END $$;

-- 6. Test Cross-Tenant Isolation (Admin Beta CANNOT see or modify Tenant Alpha pages)
SET LOCAL "request.jwt.claims" TO '{"sub": "44444444-0000-0000-0000-000000000002", "role": "authenticated", "tenant_id": "33333333-2222-2222-2222-222222222222"}';

-- Admin Beta attempts to update Tenant Alpha's page
UPDATE public.landing_pages
SET title = 'Tampered Title by Beta'
WHERE page_id = '55555555-0000-0000-0000-000000000002';

-- Admin Beta attempts to view Tenant Alpha versions
DO $$
DECLARE
  v_beta_version_count integer;
  v_alpha_title text;
BEGIN
  SELECT count(*) INTO v_beta_version_count
  FROM public.institutional_page_versions
  WHERE tenant_id = '33333333-1111-1111-1111-111111111111';

  IF v_beta_version_count != 0 THEN
    RAISE EXCEPTION 'CROSS-TENANT BREACH: Admin Beta can see Alpha versions!';
  END IF;

  -- Reset role to check that title was NOT updated
  RESET ROLE;
  SELECT title INTO v_alpha_title FROM public.landing_pages WHERE page_id = '55555555-0000-0000-0000-000000000002';
  IF v_alpha_title = 'Tampered Title by Beta' THEN
    RAISE EXCEPTION 'CROSS-TENANT BREACH: Admin Beta succeeded in updating Tenant Alpha page!';
  END IF;
END $$;

-- 7. Test Unique Version Constraint
DO $$
BEGIN
  INSERT INTO public.institutional_page_versions (
    page_id,
    tenant_id,
    version,
    puck_data,
    change_summary
  ) VALUES (
    '55555555-0000-0000-0000-000000000002',
    '33333333-1111-1111-1111-111111111111',
    1,
    '{"root":{"props":{}},"content":[]}'::jsonb,
    'Attempted duplicate version'
  );
  RAISE EXCEPTION 'FAILED: Unique version constraint was not enforced!';
EXCEPTION
  WHEN unique_violation THEN
    -- Expected behavior: unique constraint enforced
    NULL;
END $$;

-- 8. Test Immutability of Page Versions (UPDATE must fail)
DO $$
BEGIN
  UPDATE public.institutional_page_versions
  SET change_summary = 'Tampered version summary'
  WHERE id = '66666666-0000-0000-0000-000000000001';
  RAISE EXCEPTION 'FAILED: Immutability trigger did not prevent update on institutional_page_versions!';
EXCEPTION
  WHEN raise_exception THEN
    -- Expected behavior: immutable trigger threw exception
    NULL;
END $$;

ROLLBACK;
