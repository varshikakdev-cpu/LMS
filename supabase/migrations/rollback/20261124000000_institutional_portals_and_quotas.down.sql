-- ============================================================================
-- Rollback: 20261124000000_institutional_portals_and_quotas.down.sql
-- Description: Rollback institutional portals, quotas, departments, and audit logs
-- ============================================================================

-- 1. Drop audit event function
DROP FUNCTION IF EXISTS public.log_tenant_audit_event(uuid, uuid, text, text, text, text, jsonb, text);

-- 2. Drop triggers and enforcement function
DROP TRIGGER IF EXISTS trg_enforce_tenant_seat_quota_users ON public.tenant_users;
DROP TRIGGER IF EXISTS trg_enforce_tenant_seat_quota_invitations ON public.tenant_invitations;
DROP FUNCTION IF EXISTS public.enforce_tenant_seat_quota();

-- 3. Drop seat utilization function
DROP FUNCTION IF EXISTS public.get_tenant_seat_utilization(uuid);

-- 4. Drop tenant_audit_logs table and policies
DROP POLICY IF EXISTS "tenant_admins_view_own_audit_logs" ON public.tenant_audit_logs;
DROP POLICY IF EXISTS "service_role_manage_tenant_audit_logs" ON public.tenant_audit_logs;
DROP TABLE IF EXISTS public.tenant_audit_logs CASCADE;

-- 5. Drop added columns on tenants
ALTER TABLE public.tenants
  DROP COLUMN IF EXISTS brand_font,
  DROP COLUMN IF EXISTS brand_secondary,
  DROP COLUMN IF EXISTS brand_primary,
  DROP COLUMN IF EXISTS contact_phone,
  DROP COLUMN IF EXISTS contact_email,
  DROP COLUMN IF EXISTS description,
  DROP COLUMN IF EXISTS onboarding_step,
  DROP COLUMN IF EXISTS departments,
  DROP COLUMN IF EXISTS seat_quota;
