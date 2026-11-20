-- =============================================================================
-- Milestone 4 Slice 4.1: Public Marketplace Foundation Rollback
-- =============================================================================

DROP TRIGGER IF EXISTS trg_sync_course_to_marketplace_listing ON public.courses;
DROP FUNCTION IF EXISTS public.sync_course_to_marketplace_listing();

DROP TRIGGER IF EXISTS trg_marketplace_listing_approval ON public.marketplace_listings;
DROP FUNCTION IF EXISTS public.check_marketplace_listing_approval();

DROP TABLE IF EXISTS public.marketplace_listings CASCADE;
