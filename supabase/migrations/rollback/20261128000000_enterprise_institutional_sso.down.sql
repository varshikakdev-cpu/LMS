-- Rollback Migration: 20261128000000_enterprise_institutional_sso.down.sql
-- Description: Rollback Institutional SSO, SAML 2.0 & OIDC Federation Registry

DROP POLICY IF EXISTS "super_admins_manage_sso" ON public.tenant_sso_providers;
DROP POLICY IF EXISTS "tenant_admins_request_sso" ON public.tenant_sso_providers;
DROP POLICY IF EXISTS "tenant_admins_view_own_sso" ON public.tenant_sso_providers;

DROP INDEX IF EXISTS public.idx_tenant_sso_unique_issuer_per_tenant;
DROP INDEX IF EXISTS public.idx_tenant_sso_email_domains;
DROP INDEX IF EXISTS public.idx_tenant_sso_status;
DROP INDEX IF EXISTS public.idx_tenant_sso_tenant_id;

DROP TABLE IF EXISTS public.tenant_sso_providers CASCADE;
