-- Rollback Migration: 20261129000000_enterprise_audit_and_siem.down.sql
-- Description: Rollback Centralized Enterprise Audit Logging, Immutability & SIEM Export

DROP POLICY IF EXISTS "tenant_admins_view_siem_queue" ON public.tenant_siem_export_queue;
DROP POLICY IF EXISTS "tenant_admins_manage_siem_destinations" ON public.tenant_siem_destinations;
DROP POLICY IF EXISTS "service_role_insert_audit_events" ON public.enterprise_audit_events;
DROP POLICY IF EXISTS "tenant_admins_view_own_audit_events" ON public.enterprise_audit_events;

DROP TABLE IF EXISTS public.tenant_siem_export_queue CASCADE;
DROP TABLE IF EXISTS public.tenant_siem_destinations CASCADE;
DROP TABLE IF EXISTS public.enterprise_audit_events CASCADE;
