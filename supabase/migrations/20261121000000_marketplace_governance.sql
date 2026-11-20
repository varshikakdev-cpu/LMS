-- =============================================================================
-- Milestone 4 Slice 4.2: Marketplace Publishing Governance & Super-Admin Moderation
-- Schema Migration: State Machine, Review Snapshots, Audit Log, and Triggers
-- =============================================================================

-- 1. Extend courses table with distribution_scope and marketplace_status
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'distribution_scope'
    ) THEN
        ALTER TABLE public.courses 
        ADD COLUMN distribution_scope VARCHAR(20) NOT NULL DEFAULT 'tenant_only' 
        CHECK (distribution_scope IN ('tenant_only', 'marketplace_global'));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'marketplace_status'
    ) THEN
        ALTER TABLE public.courses 
        ADD COLUMN marketplace_status VARCHAR(20) NOT NULL DEFAULT 'draft';
    END IF;
END $$;

-- 2. Extend marketplace_listings table with governance columns and update status constraint
DO $$
BEGIN
    -- Drop existing status check constraint
    ALTER TABLE public.marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_status_check;

    -- Add expanded status check constraint supporting full state machine
    ALTER TABLE public.marketplace_listings ADD CONSTRAINT marketplace_listings_status_check 
    CHECK (status IN (
        'draft',
        'submitted',
        'pending_review',
        'under_review',
        'changes_requested',
        'approved',
        'rejected',
        'suspended',
        'withdrawn',
        'revision_pending'
    ));
END $$;

-- Add governance fields to marketplace_listings
ALTER TABLE public.marketplace_listings
    ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS submitted_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS approved_version INTEGER,
    ADD COLUMN IF NOT EXISTS moderator_notes TEXT,
    ADD COLUMN IF NOT EXISTS quality_score NUMERIC(3, 2),
    ADD COLUMN IF NOT EXISTS last_moderated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS last_moderated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_snapshot JSONB;

-- 3. Create marketplace_review_snapshots table
CREATE TABLE IF NOT EXISTS public.marketplace_review_snapshots (
    snapshot_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id UUID NOT NULL REFERENCES public.marketplace_listings(listing_id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL,
    snapshot_data JSONB NOT NULL,
    decision VARCHAR(30) NOT NULL CHECK (decision IN (
        'submitted',
        'under_review',
        'approved',
        'rejected',
        'changes_requested',
        'suspended',
        'reinstated',
        'withdrawn'
    )),
    decision_notes TEXT,
    reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_review_snapshots_listing 
    ON public.marketplace_review_snapshots(listing_id, revision_number DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_review_snapshots_tenant 
    ON public.marketplace_review_snapshots(tenant_id);

-- 4. Create marketplace_moderation_audit_log table
CREATE TABLE IF NOT EXISTS public.marketplace_moderation_audit_log (
    log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id UUID NOT NULL REFERENCES public.marketplace_listings(listing_id) ON DELETE CASCADE,
    course_id INTEGER REFERENCES public.courses(course_id) ON DELETE SET NULL,
    tenant_id UUID REFERENCES public.tenants(id) ON DELETE SET NULL,
    action VARCHAR(50) NOT NULL,
    previous_status VARCHAR(30),
    new_status VARCHAR(30),
    actor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_role VARCHAR(30) NOT NULL,
    notes TEXT,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_audit_listing 
    ON public.marketplace_moderation_audit_log(listing_id, created_at DESC);

-- 5. Enable RLS on newly created governance tables
ALTER TABLE public.marketplace_review_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_moderation_audit_log ENABLE ROW LEVEL SECURITY;

-- RLS: marketplace_review_snapshots
-- Public visitors have zero access to review snapshots
-- Tenant staff can view snapshots of their own tenant's courses
DROP POLICY IF EXISTS "tenant_staff_view_review_snapshots" ON public.marketplace_review_snapshots;
CREATE POLICY "tenant_staff_view_review_snapshots"
    ON public.marketplace_review_snapshots
    FOR SELECT TO authenticated
    USING (
        tenant_id = (SELECT public.get_tenant_id())
        OR (SELECT public.is_super_admin())
    );

-- Super-admins can insert review snapshots
DROP POLICY IF EXISTS "super_admins_insert_review_snapshots" ON public.marketplace_review_snapshots;
CREATE POLICY "super_admins_insert_review_snapshots"
    ON public.marketplace_review_snapshots
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT public.is_super_admin())
        OR (SELECT public.get_tenant_role()) IN ('admin', 'teacher')
    );

-- RLS: marketplace_moderation_audit_log
-- Tenant staff can read audit logs for their tenant
DROP POLICY IF EXISTS "tenant_staff_view_marketplace_audit_log" ON public.marketplace_moderation_audit_log;
CREATE POLICY "tenant_staff_view_marketplace_audit_log"
    ON public.marketplace_moderation_audit_log
    FOR SELECT TO authenticated
    USING (
        tenant_id = (SELECT public.get_tenant_id())
        OR (SELECT public.is_super_admin())
    );

-- Super-admins and triggers can insert audit logs
DROP POLICY IF EXISTS "authenticated_insert_marketplace_audit_log" ON public.marketplace_moderation_audit_log;
CREATE POLICY "authenticated_insert_marketplace_audit_log"
    ON public.marketplace_moderation_audit_log
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT public.is_super_admin())
        OR (SELECT public.get_tenant_role()) IN ('admin', 'teacher')
    );

-- 6. Upgraded Trigger Function: Check Marketplace Listing Approval & Governance
CREATE OR REPLACE FUNCTION public.check_marketplace_listing_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
    v_is_super_admin BOOLEAN := false;
    v_actor_id UUID;
BEGIN
    v_actor_id := auth.uid();
    
    -- Check if caller is super admin (via helper function, JWT claims, or super_admins table)
    IF public.is_super_admin() 
       OR coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'role'), '') = 'service_role'
       OR EXISTS (SELECT 1 FROM public.super_admins WHERE user_id = v_actor_id) THEN
        v_is_super_admin := true;
    END IF;

    -- Privilege check: Only super-admins can set moderator-controlled states
    IF NEW.status IN ('under_review', 'approved', 'rejected', 'changes_requested', 'suspended') 
       AND (OLD.status IS DISTINCT FROM NEW.status) THEN
        IF NOT v_is_super_admin THEN
            RAISE EXCEPTION 'Only platform super-administrators can moderate marketplace listings (attempted status: %)', NEW.status;
        END IF;

        -- Submitter != Reviewer separation enforcement:
        -- Super-admins cannot approve their own authored course without explicit audited justification
        IF NEW.status = 'approved' AND NEW.author_id IS NOT NULL AND NEW.author_id = v_actor_id THEN
            IF coalesce(NEW.moderator_notes, '') NOT LIKE '%[SELF_REVIEW_AUTHORIZED]%' THEN
                RAISE EXCEPTION 'Separation of duties violation: Platform administrators cannot approve their own course listings without explicit audit override.';
            END IF;
        END IF;

        NEW.last_moderated_by := v_actor_id;
        NEW.last_moderated_at := NOW();

        IF NEW.status = 'approved' THEN
            NEW.reviewed_at := NOW();
            NEW.reviewed_by := v_actor_id;
            NEW.approved_version := NEW.version;
            NEW.is_published := true;
        ELSIF NEW.status IN ('rejected', 'changes_requested', 'suspended') THEN
            NEW.is_published := false;
        END IF;
    END IF;

    -- Submitter actions: Instructors can set draft, submitted/pending_review, withdrawn, or revision_pending
    IF NEW.status IN ('submitted', 'pending_review') AND (OLD.status IS DISTINCT FROM NEW.status) THEN
        NEW.submitted_at := NOW();
        NEW.submitted_version := NEW.version;
        NEW.is_published := false;
    ELSIF NEW.status = 'withdrawn' AND (OLD.status IS DISTINCT FROM 'withdrawn') THEN
        NEW.is_published := false;
    END IF;

    -- Increment version on any status change or significant metadata modification
    IF (OLD.status IS DISTINCT FROM NEW.status) THEN
        NEW.version := coalesce(OLD.version, 1) + 1;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- 7. Upgraded Trigger Function: Synchronize Course to Marketplace Listing
CREATE OR REPLACE FUNCTION public.sync_course_to_marketplace_listing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
    -- If course is unpublished or soft-deleted, immediately revoke public visibility
    IF (NEW.status != 'published' OR NEW.deleted_at IS NOT NULL) THEN
        UPDATE public.marketplace_listings
        SET is_published = false, updated_at = NOW()
        WHERE course_id = NEW.course_id;

        NEW.marketplace_status := 'unpublished';
    ELSIF (NEW.status = 'published' AND NEW.deleted_at IS NULL) THEN
        -- Only restore public visibility if marketplace status is 'approved'
        UPDATE public.marketplace_listings
        SET is_published = true, updated_at = NOW()
        WHERE course_id = NEW.course_id
        AND status = 'approved';

        -- Update course.marketplace_status from listing
        SELECT status INTO NEW.marketplace_status
        FROM public.marketplace_listings
        WHERE course_id = NEW.course_id;
        IF NEW.marketplace_status IS NULL THEN
            NEW.marketplace_status := 'not_listed';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;
