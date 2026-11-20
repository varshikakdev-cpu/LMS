-- ============================================================================
-- Rollback Migration: 20261122000000_marketplace_cart_checkout.down.sql
-- Description: Revert Marketplace Cart, Orders, and Cross-Tenant Policies
-- Milestone 4 Slice 4.3 Rollback
-- ============================================================================

-- 1. Drop Cross-Tenant Policies
DROP POLICY IF EXISTS "Entitled learners can view course lessons" ON public.lessons;
DROP POLICY IF EXISTS "Entitled learners can view their courses" ON public.courses;
DROP POLICY IF EXISTS "Students view all own enrollments" ON public.enrollments;
DROP POLICY IF EXISTS "Students view all own entitlements" ON public.entitlements;

-- 2. Drop Order Items & Orders
DROP TABLE IF EXISTS public.marketplace_order_items CASCADE;
DROP TABLE IF EXISTS public.marketplace_orders CASCADE;

-- 3. Drop Cart Items
DROP TABLE IF EXISTS public.marketplace_cart_items CASCADE;

-- 4. Restore Slice 4.2 check_marketplace_listing_approval() function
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

    IF public.is_super_admin() 
       OR coalesce((current_setting('request.jwt.claims', true)::jsonb ->> 'role'), '') = 'service_role'
       OR EXISTS (SELECT 1 FROM public.super_admins WHERE user_id = v_actor_id) THEN
        v_is_super_admin := true;
    END IF;

    IF NEW.status IN ('under_review', 'approved', 'rejected', 'changes_requested', 'suspended') 
       AND (OLD.status IS DISTINCT FROM NEW.status) THEN
        IF NOT v_is_super_admin THEN
            RAISE EXCEPTION 'Only platform super-administrators can moderate marketplace listings (attempted status: %)', NEW.status;
        END IF;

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
