-- =============================================================================
-- Rollback Migration for Milestone 4 Slice 4.2
-- =============================================================================

-- Drop tables
DROP TABLE IF EXISTS public.marketplace_moderation_audit_log CASCADE;
DROP TABLE IF EXISTS public.marketplace_review_snapshots CASCADE;

-- Revert columns from marketplace_listings
ALTER TABLE public.marketplace_listings
    DROP COLUMN IF EXISTS approved_snapshot,
    DROP COLUMN IF EXISTS last_moderated_at,
    DROP COLUMN IF EXISTS last_moderated_by,
    DROP COLUMN IF EXISTS quality_score,
    DROP COLUMN IF EXISTS moderator_notes,
    DROP COLUMN IF EXISTS approved_version,
    DROP COLUMN IF EXISTS submitted_version,
    DROP COLUMN IF EXISTS version;

-- Revert status constraint on marketplace_listings
ALTER TABLE public.marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_status_check;
ALTER TABLE public.marketplace_listings ADD CONSTRAINT marketplace_listings_status_check 
    CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected', 'suspended', 'withdrawn'));

-- Revert columns from courses
ALTER TABLE public.courses
    DROP COLUMN IF EXISTS marketplace_status,
    DROP COLUMN IF EXISTS distribution_scope;
