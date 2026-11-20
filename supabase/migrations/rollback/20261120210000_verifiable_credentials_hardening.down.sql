-- Rollback: 20261120210000_verifiable_credentials_hardening.down.sql

DROP POLICY IF EXISTS "tenant_staff_manage_issuer_keys" ON public.issuer_keys;
DROP POLICY IF EXISTS "tenant_staff_view_issuer_keys" ON public.issuer_keys;

DROP TABLE IF EXISTS public.credential_audit_events CASCADE;
DROP TABLE IF EXISTS public.credential_status_entries CASCADE;

ALTER TABLE public.certificates
  DROP COLUMN IF EXISTS credential_status_id,
  DROP COLUMN IF EXISTS signing_key_id;

ALTER TABLE public.issuer_keys
  DROP COLUMN IF EXISTS rotated_at,
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS tenant_id;
