





-- =============================================================================
-- Migration: Decouple Tenant Session Context and Harden RLS
-- Milestone 1 — Slice 1.1: Tenant Session Flapping Remediation
--
-- Objective:
-- 1. Enable secure request-driven tenant context for authenticated users
--    without mutating global `app_metadata.tenant_id`.
-- 2. Verify incoming request headers against authoritative `tenant_users` membership
--    (status = 'active') to prevent client header spoofing / BOLA attacks.
-- 3. Scope `get_tenant_role()` to the active tenant in `tenant_users` to prevent
--    cross-tenant privilege escalation (e.g. an admin in School A operating as
--    an admin in School B).
-- 4. Fail closed for unverified, non-member, or banned requests.
-- =============================================================================

-- 1. Update public.get_tenant_id()
CREATE OR REPLACE FUNCTION public.get_tenant_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_header_tenant uuid;
  v_jwt_tenant uuid;
BEGIN
  -- Branch 1: Anonymous visitors (auth.uid() IS NULL)
  -- Uses proxy-verified x-tenant-id header (for public catalog/landing reads),
  -- falling back to default tenant.
  IF auth.uid() IS NULL THEN
    BEGIN
      RETURN COALESCE(
        (current_setting('request.headers', true)::json ->> 'x-tenant-id')::uuid,
        '00000000-0000-0000-0000-000000000001'::uuid
      );
    EXCEPTION WHEN OTHERS THEN
      RETURN '00000000-0000-0000-0000-000000000001'::uuid;
    END;
  END IF;

  -- Branch 2: Authenticated user with x-tenant-id header from proxy
  BEGIN
    v_header_tenant := (current_setting('request.headers', true)::json ->> 'x-tenant-id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_header_tenant := NULL;
  END;

  IF v_header_tenant IS NOT NULL THEN
    -- Verify the authenticated caller is an ACTIVE member of the requested tenant,
    -- or is a platform super admin. If not, do NOT trust the header.
    IF EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid()
        AND tenant_id = v_header_tenant
        AND status = 'active'
    ) OR EXISTS (
      SELECT 1 FROM public.super_admins
      WHERE user_id = auth.uid()
    ) THEN
      RETURN v_header_tenant;
    END IF;
  END IF;

  -- Branch 3: Fallback to JWT claims (if valid active membership)
  BEGIN
    v_jwt_tenant := (current_setting('request.jwt.claims', true)::jsonb ->> 'tenant_id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_jwt_tenant := NULL;
  END;

  IF v_jwt_tenant IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.tenant_users
      WHERE user_id = auth.uid()
        AND tenant_id = v_jwt_tenant
        AND status = 'active'
    ) OR EXISTS (
      SELECT 1 FROM public.super_admins
      WHERE user_id = auth.uid()
    ) THEN
      RETURN v_jwt_tenant;
    END IF;
  END IF;

  -- Branch 4: Fail closed (match no rows) for authenticated users without verified active membership
  RETURN NULL;
END;
$$;

-- 2. Update public.get_tenant_role()
CREATE OR REPLACE FUNCTION public.get_tenant_role()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_active_tenant uuid;
  v_role text;
BEGIN
  -- Super admin check first
  IF EXISTS (
    SELECT 1 FROM public.super_admins
    WHERE user_id = auth.uid()
  ) THEN
    RETURN 'admin';
  END IF;

  v_active_tenant := public.get_tenant_id();

  IF v_active_tenant IS NULL OR auth.uid() IS NULL THEN
    RETURN 'student';
  END IF;

  -- Lookup authoritative role in tenant_users for the active tenant
  SELECT tu.role::text INTO v_role
  FROM public.tenant_users tu
  WHERE tu.user_id = auth.uid()
    AND tu.tenant_id = v_active_tenant
    AND tu.status = 'active'
  LIMIT 1;

  RETURN COALESCE(v_role, 'student');
END;
$$;

-- Function Privileges
GRANT EXECUTE ON FUNCTION public.get_tenant_id() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_tenant_role() TO anon, authenticated, service_role;

-- Comments
COMMENT ON FUNCTION public.get_tenant_id() IS 'Returns active tenant ID for current request. Validates header against active tenant_users membership for authenticated callers to prevent spoofing without session flapping.';
COMMENT ON FUNCTION public.get_tenant_role() IS 'Returns active tenant role from tenant_users for current active tenant ID, preventing cross-tenant privilege elevation.';
