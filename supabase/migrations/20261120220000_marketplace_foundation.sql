-- =============================================================================
-- Milestone 4 Slice 4.1: Public Marketplace Foundation
-- Schema Migration: marketplace_listings, Triggers, and Cross-Tenant RLS
-- =============================================================================

-- 1. Create marketplace_listings table
CREATE TABLE IF NOT EXISTS public.marketplace_listings (
    listing_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id INTEGER NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    author_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT,
    short_description TEXT,
    thumbnail_url TEXT,
    trailer_url TEXT,
    level VARCHAR(20) NOT NULL DEFAULT 'all_levels' CHECK (level IN ('all_levels', 'beginner', 'intermediate', 'advanced')),
    estimated_duration_minutes INTEGER DEFAULT 0,
    language VARCHAR(10) NOT NULL DEFAULT 'en',
    category_id INTEGER REFERENCES public.course_categories(id) ON DELETE SET NULL,
    category_name TEXT,
    tags TEXT[] DEFAULT '{}',
    learning_objectives TEXT[] DEFAULT '{}',
    publisher_name TEXT NOT NULL,
    publisher_logo_url TEXT,
    publisher_slug TEXT NOT NULL,
    author_name TEXT,
    author_avatar_url TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'approved', 'rejected', 'suspended', 'withdrawn')),
    is_published BOOLEAN NOT NULL DEFAULT false,
    price_cents INTEGER DEFAULT 0,
    currency VARCHAR(3) DEFAULT 'USD',
    is_free BOOLEAN NOT NULL DEFAULT true,
    featured BOOLEAN DEFAULT false,
    rating_avg NUMERIC(3,2) DEFAULT NULL,
    rating_count INTEGER DEFAULT 0,
    published_lesson_count INTEGER DEFAULT 0,
    preview_lesson_count INTEGER DEFAULT 0,
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    rejection_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_marketplace_listings_course UNIQUE (course_id)
);

-- 2. Indexes for fast search, filtering, and cross-tenant queries
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_public_catalog 
    ON public.marketplace_listings(status, is_published, featured)
    WHERE status = 'approved' AND is_published = true;

CREATE INDEX IF NOT EXISTS idx_marketplace_listings_category 
    ON public.marketplace_listings(category_name)
    WHERE status = 'approved' AND is_published = true;

CREATE INDEX IF NOT EXISTS idx_marketplace_listings_level 
    ON public.marketplace_listings(level)
    WHERE status = 'approved' AND is_published = true;

CREATE INDEX IF NOT EXISTS idx_marketplace_listings_tenant 
    ON public.marketplace_listings(tenant_id);

CREATE INDEX IF NOT EXISTS idx_marketplace_listings_slug 
    ON public.marketplace_listings(slug);

-- Full text search index
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_search
    ON public.marketplace_listings USING gin(to_tsvector('english', title || ' ' || coalesce(description, '') || ' ' || coalesce(short_description, '')));

-- 3. Row-Level Security (RLS) Policies

ALTER TABLE public.marketplace_listings ENABLE ROW LEVEL SECURITY;

-- Anonymous and public users can read approved, published listings only
DROP POLICY IF EXISTS "public_read_approved_marketplace_listings" ON public.marketplace_listings;
CREATE POLICY "public_read_approved_marketplace_listings"
    ON public.marketplace_listings
    FOR SELECT TO public
    USING (status = 'approved' AND is_published = true);

-- Tenant staff can view their own tenant's listings regardless of status
DROP POLICY IF EXISTS "tenant_staff_view_own_marketplace_listings" ON public.marketplace_listings;
CREATE POLICY "tenant_staff_view_own_marketplace_listings"
    ON public.marketplace_listings
    FOR SELECT TO authenticated
    USING (
        tenant_id = (SELECT public.get_tenant_id())
        AND (
            author_id = (SELECT auth.uid())
            OR (SELECT public.get_tenant_role()) IN ('admin', 'teacher')
            OR (SELECT public.is_super_admin())
        )
    );

-- Tenant staff can insert draft or pending review listings for their courses
DROP POLICY IF EXISTS "tenant_staff_insert_own_marketplace_listings" ON public.marketplace_listings;
CREATE POLICY "tenant_staff_insert_own_marketplace_listings"
    ON public.marketplace_listings
    FOR INSERT TO authenticated
    WITH CHECK (
        tenant_id = (SELECT public.get_tenant_id())
        AND (SELECT public.get_tenant_role()) IN ('admin', 'teacher')
        AND status IN ('draft', 'pending_review', 'withdrawn')
    );

-- Tenant staff can update their own listings (cannot set approved or suspended)
DROP POLICY IF EXISTS "tenant_staff_update_own_marketplace_listings" ON public.marketplace_listings;
CREATE POLICY "tenant_staff_update_own_marketplace_listings"
    ON public.marketplace_listings
    FOR UPDATE TO authenticated
    USING (
        tenant_id = (SELECT public.get_tenant_id())
        AND (SELECT public.get_tenant_role()) IN ('admin', 'teacher')
    )
    WITH CHECK (
        tenant_id = (SELECT public.get_tenant_id())
        AND status IN ('draft', 'pending_review', 'withdrawn')
    );

-- Super admins can view, update, approve, reject, or suspend any listing
DROP POLICY IF EXISTS "super_admins_manage_marketplace_listings" ON public.marketplace_listings;
CREATE POLICY "super_admins_manage_marketplace_listings"
    ON public.marketplace_listings
    FOR ALL TO authenticated
    USING ((SELECT public.is_super_admin()))
    WITH CHECK ((SELECT public.is_super_admin()));

-- 4. Trigger: Enforce super-admin approval constraint on marketplace_listings
CREATE OR REPLACE FUNCTION public.check_marketplace_listing_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
    -- Only platform super admins can set status to 'approved' or 'suspended'
    IF NEW.status IN ('approved', 'suspended') AND (OLD.status IS DISTINCT FROM NEW.status) THEN
        IF NOT public.is_super_admin() THEN
            RAISE EXCEPTION 'Only platform super administrators can approve or suspend marketplace listings';
        END IF;
        IF NEW.status = 'approved' THEN
            NEW.reviewed_at = NOW();
            NEW.reviewed_by = auth.uid();
        END IF;
    END IF;

    -- If submitted for review, set submitted_at
    IF NEW.status = 'pending_review' AND (OLD.status IS DISTINCT FROM 'pending_review') THEN
        NEW.submitted_at = NOW();
        NEW.reviewed_at = NULL;
        NEW.reviewed_by = NULL;
        NEW.rejection_reason = NULL;
    END IF;

    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_marketplace_listing_approval ON public.marketplace_listings;
CREATE TRIGGER trg_marketplace_listing_approval
    BEFORE INSERT OR UPDATE OF status ON public.marketplace_listings
    FOR EACH ROW
    EXECUTE FUNCTION public.check_marketplace_listing_approval();

-- 5. Trigger: Cascade course publication / deletion state to marketplace_listings
CREATE OR REPLACE FUNCTION public.sync_course_to_marketplace_listing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
    -- If course is unpublished or soft-deleted, immediately mark listing as unpublished
    IF (NEW.status != 'published' OR NEW.deleted_at IS NOT NULL) THEN
        UPDATE public.marketplace_listings
        SET is_published = false, updated_at = NOW()
        WHERE course_id = NEW.course_id;
    ELSIF (NEW.status = 'published' AND NEW.deleted_at IS NULL) THEN
        UPDATE public.marketplace_listings
        SET is_published = true, updated_at = NOW()
        WHERE course_id = NEW.course_id;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_course_to_marketplace_listing ON public.courses;
CREATE TRIGGER trg_sync_course_to_marketplace_listing
    AFTER UPDATE OF status, deleted_at ON public.courses
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_course_to_marketplace_listing();
