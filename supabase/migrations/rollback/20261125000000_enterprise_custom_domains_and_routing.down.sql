-- ============================================================================
-- Rollback: 20261125000000_enterprise_custom_domains_and_routing.down.sql
-- Description: Rollback enterprise custom domains and routing synchronization
-- ============================================================================

-- 1. Drop trigger and sync function
DROP TRIGGER IF EXISTS trg_sync_tenant_primary_domain ON public.tenant_domains;
DROP FUNCTION IF EXISTS public.sync_tenant_primary_domain();

-- 2. Drop RLS policies
DROP POLICY IF EXISTS "tenant_admins_manage_own_domains" ON public.tenant_domains;
DROP POLICY IF EXISTS "service_role_manage_tenant_domains" ON public.tenant_domains;

-- 3. Drop tenant_domains table and indexes
DROP TABLE IF EXISTS public.tenant_domains CASCADE;
