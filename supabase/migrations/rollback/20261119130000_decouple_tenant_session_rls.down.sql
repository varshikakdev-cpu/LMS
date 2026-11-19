-- =============================================================================
-- Rollback Migration: Decouple Tenant Session Context and Harden RLS
-- Milestone 1 — Slice 1.1 Rollback
-- =============================================================================

-- Revert get_tenant_id() to 20260612170000_harden_get_tenant_id.sql version
CREATE OR REPLACE FUNCTION public.get_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT CASE
    -- 1. JWT claim (authenticated users with tenant context)
    WHEN (current_setting('request.jwt.claims', true)::jsonb ->> 'tenant_id') IS NOT NULL
      THEN (current_setting('request.jwt.claims', true)::jsonb ->> 'tenant_id')::uuid
    -- 2. Anon on a tenant subdomain: header from proxy.ts, else default tenant
    WHEN auth.uid() IS NULL
      THEN COALESCE(
        (current_setting('request.headers', true)::json ->> 'x-tenant-id')::uuid,
        '00000000-0000-0000-0000-000000000001'::uuid
      )
    -- 3. Authenticated but claim-less: fail closed (match nothing)
    ELSE NULL
  END;
$$;

-- Revert get_tenant_role() to 20260330200000_rls_performance_and_security_hardening.sql version
CREATE OR REPLACE FUNCTION public.get_tenant_role()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(
    current_setting('request.jwt.claims', true)::jsonb ->>'tenant_role',
    'student'
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_tenant_id() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_tenant_role() TO anon, authenticated, service_role;
