-- Rollback M9 Payment Orchestration & Ledger
DROP FUNCTION IF EXISTS public.m9_transition_payment_order(uuid, uuid, text, text, bigint);
DROP TABLE IF EXISTS public.seller_onboarding_profiles CASCADE;
DROP TABLE IF EXISTS public.payment_ledger_entries CASCADE;
DROP TABLE IF EXISTS public.payment_webhook_inbox CASCADE;
DROP TABLE IF EXISTS public.payment_orchestration_orders CASCADE;
