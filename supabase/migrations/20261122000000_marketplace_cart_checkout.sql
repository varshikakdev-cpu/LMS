-- ============================================================================
-- Migration: 20261122000000_marketplace_cart_checkout.sql
-- Description: Marketplace Cart, Checkout Orchestration, Cross-Tenant Entitlements
-- Author: MAKT Principal SaaS Architect & PostgreSQL Security Specialist
-- Milestone 4 Slice 4.3
-- ============================================================================

-- 1. HARDEN SEPARATION OF DUTIES TRIGGER (PHASE 0 REMEDIATION)
-- Eliminates text-matching bypass on moderator_notes; strictly enforces four-eyes principle.
CREATE OR REPLACE FUNCTION public.check_marketplace_listing_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
    v_actor_id uuid;
    v_is_super_admin boolean := false;
BEGIN
    v_actor_id := auth.uid();

    -- Determine authoritative super-admin status
    IF public.is_super_admin() 
       OR coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'role'), '') = 'service_role'
       OR EXISTS (SELECT 1 FROM public.super_admins WHERE user_id = v_actor_id) THEN
        v_is_super_admin := true;
    END IF;

    -- Privilege check: Only super-admins can set moderator-controlled states
    IF NEW.status IN ('under_review', 'approved', 'rejected', 'changes_requested', 'suspended') 
       AND (OLD.status IS DISTINCT FROM NEW.status) THEN
        IF NOT v_is_super_admin THEN
            RAISE EXCEPTION 'Only platform super-administrators can moderate marketplace listings (attempted status: %)', NEW.status
                USING ERRCODE = '42501';
        END IF;

        -- Hard Submitter != Reviewer separation enforcement:
        -- Super-admins cannot approve their own course under ANY circumstance.
        -- Independent peer review is strictly required. No user-controlled text can bypass this.
        IF NEW.status = 'approved' AND NEW.author_id IS NOT NULL AND NEW.author_id = v_actor_id THEN
            RAISE EXCEPTION 'Separation of duties violation: Platform administrators cannot self-approve their own course listings. Independent peer review is required.'
                USING ERRCODE = 'P0001';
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

    RETURN NEW;
END;
$$;


-- 2. MARKETPLACE CART ITEMS TABLE
CREATE TABLE IF NOT EXISTS public.marketplace_cart_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    listing_id UUID NOT NULL REFERENCES public.marketplace_listings(listing_id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
    seller_tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_marketplace_cart_user_listing UNIQUE (user_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_cart_user ON public.marketplace_cart_items(user_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_cart_listing ON public.marketplace_cart_items(listing_id);

ALTER TABLE public.marketplace_cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_cart_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own cart items" ON public.marketplace_cart_items;
CREATE POLICY "Users can manage own cart items"
    ON public.marketplace_cart_items
    FOR ALL
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);


-- 3. MARKETPLACE ORDERS TABLE
CREATE TABLE IF NOT EXISTS public.marketplace_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number TEXT NOT NULL UNIQUE,
    buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'awaiting_payment'
        CHECK (status IN (
            'checkout_started',
            'awaiting_payment',
            'processing',
            'completed',
            'failed',
            'cancelled',
            'expired',
            'refunded',
            'partially_refunded'
        )),
    currency TEXT NOT NULL DEFAULT 'USD',
    total_amount NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    total_minor_units BIGINT NOT NULL DEFAULT 0,
    is_free BOOLEAN NOT NULL DEFAULT false,
    transaction_id INTEGER REFERENCES public.transactions(transaction_id) ON DELETE SET NULL,
    payment_provider TEXT,
    idempotency_key TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_marketplace_orders_buyer ON public.marketplace_orders(buyer_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_status ON public.marketplace_orders(status);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_idempotency ON public.marketplace_orders(idempotency_key);

ALTER TABLE public.marketplace_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_orders FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Buyers can view own orders" ON public.marketplace_orders;
CREATE POLICY "Buyers can view own orders"
    ON public.marketplace_orders
    FOR SELECT
    TO authenticated
    USING (auth.uid() = buyer_id);

DROP POLICY IF EXISTS "Super admins can view all marketplace orders" ON public.marketplace_orders;
CREATE POLICY "Super admins can view all marketplace orders"
    ON public.marketplace_orders
    FOR SELECT
    TO authenticated
    USING (public.is_super_admin());


-- 4. MARKETPLACE ORDER ITEMS TABLE
CREATE TABLE IF NOT EXISTS public.marketplace_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
    listing_id UUID NOT NULL REFERENCES public.marketplace_listings(listing_id) ON DELETE RESTRICT,
    course_id INTEGER NOT NULL REFERENCES public.courses(course_id) ON DELETE RESTRICT,
    seller_tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    seller_id UUID,
    price NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'fulfilled', 'revoked', 'failed')),
    entitlement_id BIGINT REFERENCES public.entitlements(entitlement_id) ON DELETE SET NULL,
    fulfilled_at TIMESTAMPTZ,
    CONSTRAINT uq_marketplace_order_listing UNIQUE (order_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_order_items_order ON public.marketplace_order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_order_items_seller ON public.marketplace_order_items(seller_tenant_id);

ALTER TABLE public.marketplace_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_order_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Buyers can view own order items" ON public.marketplace_order_items;
CREATE POLICY "Buyers can view own order items"
    ON public.marketplace_order_items
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.marketplace_orders o
            WHERE o.id = marketplace_order_items.order_id
            AND o.buyer_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Sellers can view own order items" ON public.marketplace_order_items;
CREATE POLICY "Sellers can view own order items"
    ON public.marketplace_order_items
    FOR SELECT
    TO authenticated
    USING (
        seller_tenant_id = public.get_tenant_id()
        AND public.get_tenant_role() IN ('teacher', 'admin')
    );

DROP POLICY IF EXISTS "Super admins can view all marketplace order items" ON public.marketplace_order_items;
CREATE POLICY "Super admins can view all marketplace order items"
    ON public.marketplace_order_items
    FOR SELECT
    TO authenticated
    USING (public.is_super_admin());


-- 5. CROSS-TENANT LEARNER ACCESS RLS HARDENING
-- Enables cross-tenant students to view their own entitlements, enrollments, and lessons
-- without compromising seller tenant administrative isolation.

-- Entitlements: Students can view all their own entitlements across all institutions
DROP POLICY IF EXISTS "Students view all own entitlements" ON public.entitlements;
CREATE POLICY "Students view all own entitlements"
    ON public.entitlements
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

-- Enrollments: Students can view all their own enrollments across all institutions
DROP POLICY IF EXISTS "Students view all own enrollments" ON public.enrollments;
CREATE POLICY "Students view all own enrollments"
    ON public.enrollments
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

-- Courses: Entitled students can view enrolled courses across institutions
DROP POLICY IF EXISTS "Entitled learners can view their courses" ON public.courses;
CREATE POLICY "Entitled learners can view their courses"
    ON public.courses
    FOR SELECT
    TO authenticated
    USING (public.has_course_access(auth.uid(), courses.course_id::integer));

-- Lessons: Entitled students can view published lessons of their enrolled courses across institutions
DROP POLICY IF EXISTS "Entitled learners can view course lessons" ON public.lessons;
CREATE POLICY "Entitled learners can view course lessons"
    ON public.lessons
    FOR SELECT
    TO authenticated
    USING (
        status = 'published'
        AND (publish_at IS NULL OR publish_at <= now())
        AND public.has_course_access(auth.uid(), lessons.course_id::integer)
    );
