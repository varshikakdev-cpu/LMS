-- Rollback for Milestone 6.3 — Secure AI Tutor Knowledge Engine & Budget Ledger
DROP FUNCTION IF EXISTS public.ai_release_budget(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.ai_settle_budget(uuid, uuid, bigint);
DROP FUNCTION IF EXISTS public.ai_reserve_budget(uuid, uuid, text, text, text, text, bigint, integer);
DROP FUNCTION IF EXISTS public.rag_hybrid_search(uuid, integer, text, extensions.vector, integer);

DROP TABLE IF EXISTS public.ai_budget_ledger CASCADE;
DROP TABLE IF EXISTS public.ai_budget_reservations CASCADE;
DROP TABLE IF EXISTS public.ai_budget_policies CASCADE;
DROP TABLE IF EXISTS public.rag_indexing_outbox CASCADE;
DROP TABLE IF EXISTS public.rag_document_chunks CASCADE;
DROP TABLE IF EXISTS public.rag_knowledge_documents CASCADE;
