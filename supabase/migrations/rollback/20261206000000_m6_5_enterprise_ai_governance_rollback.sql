-- Rollback M6.5 Enterprise AI Governance
DROP FUNCTION IF EXISTS public.log_ai_governance_event(uuid, uuid, text, text, text, jsonb, jsonb, text, text);

DROP INDEX IF EXISTS public.idx_ai_budget_res_tenant_sim_created;
ALTER TABLE public.ai_budget_ledger
  DROP COLUMN IF EXISTS is_simulated,
  DROP COLUMN IF EXISTS mode,
  DROP COLUMN IF EXISTS course_id;

ALTER TABLE public.ai_budget_reservations
  DROP COLUMN IF EXISTS is_simulated,
  DROP COLUMN IF EXISTS mode,
  DROP COLUMN IF EXISTS course_id;

DROP TABLE IF EXISTS public.ai_governance_audit_events CASCADE;
DROP TABLE IF EXISTS public.tenant_ai_governance_policies CASCADE;
