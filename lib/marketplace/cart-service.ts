/**
 * Marketplace Shopping Cart Service
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Implements persistent shopping cart functionality across multi-tenant courses.
 * All pricing and ownership evaluations are executed server-side.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { withSlug } from '@/lib/slug'
import type {
  MarketplaceCartItem,
  MarketplaceCartSummary,
  SellerCartGroup,
  MarketplaceListing,
} from './types'

/**
 * Retrieves the full persistent cart for an authenticated user.
 * Validates course availability, live catalog pricing, and detects already-owned courses.
 */
export async function getCart(userId: string): Promise<MarketplaceCartSummary> {
  const admin = createAdminClient()

  // 1. Fetch persistent cart items for this buyer
  const { data: cartRows, error: cartErr } = await admin
    .from('marketplace_cart_items')
    .select(`
      id,
      user_id,
      listing_id,
      course_id,
      seller_tenant_id,
      added_at
    `)
    .eq('user_id', userId)
    .order('added_at', { ascending: false })

  if (cartErr || !cartRows || cartRows.length === 0) {
    return {
      items: [],
      item_count: 0,
      total_amount: 0,
      currency: 'USD',
      is_free_checkout: true,
      has_unavailable_items: false,
      has_already_owned_items: false,
      grouped_by_seller: [],
    }
  }

  // 2. Fetch associated listings, courses, and seller tenant profiles
  const listingIds = cartRows.map((r) => r.listing_id)
  const courseIds = cartRows.map((r) => r.course_id)

  const [listingsRes, coursesRes, tenantsRes, entitlementsRes] = await Promise.all([
    admin.from('marketplace_listings').select('*').in('listing_id', listingIds),
    admin.from('courses').select('course_id, title, thumbnail_url, status, deleted_at').in('course_id', courseIds),
    admin.from('tenants').select('id, name, slug').limit(100),
    admin.from('entitlements')
      .select('course_id, status, expires_at')
      .eq('user_id', userId)
      .in('course_id', courseIds)
      .eq('status', 'active')
      .limit(100),
  ])

  const listingsMap = new Map<string, MarketplaceListing>()
  for (const l of listingsRes.data || []) {
    listingsMap.set(l.listing_id, l as unknown as MarketplaceListing)
  }

  const coursesMap = new Map<number, { title: string; thumbnail_url: string | null; status: string; deleted_at: string | null }>()
  for (const c of coursesRes.data || []) {
    coursesMap.set(c.course_id, c)
  }

  const tenantsMap = new Map<string, { id: string; name: string; slug: string }>()
  for (const t of tenantsRes.data || []) {
    tenantsMap.set(t.id, t)
  }

  const ownedCourseIds = new Set<number>()
  const now = Date.now()
  for (const e of entitlementsRes.data || []) {
    if (!e.expires_at || new Date(e.expires_at).getTime() > now) {
      ownedCourseIds.add(e.course_id)
    }
  }

  // 3. Assemble verified cart items
  const items: MarketplaceCartItem[] = []
  let totalCents = 0
  let primaryCurrency = 'USD'
  let hasUnavailable = false
  let hasAlreadyOwned = false

  for (const row of cartRows) {
    const listing = listingsMap.get(row.listing_id)
    const course = coursesMap.get(row.course_id)
    const seller = tenantsMap.get(row.seller_tenant_id)

    // A course is available only if listing is approved & published AND source course is published
    const isAvailable = Boolean(
      listing &&
      ['approved', 'revision_pending'].includes(listing.status) &&
      listing.is_published &&
      course &&
      course.status === 'published' &&
      !course.deleted_at
    )

    if (!isAvailable) {
      hasUnavailable = true
    }

    const isOwned = ownedCourseIds.has(row.course_id)
    if (isOwned) {
      hasAlreadyOwned = true
    }

    // Authoritative pricing from active listing
    const price = listing ? Number(listing.price_cents || 0) / 100 : 0
    const currency = listing?.currency || 'USD'
    primaryCurrency = currency

    if (isAvailable && !isOwned) {
      totalCents += (listing?.price_cents || 0)
    }

    items.push({
      id: row.id,
      user_id: row.user_id,
      listing_id: row.listing_id,
      course_id: row.course_id,
      seller_tenant_id: row.seller_tenant_id,
      added_at: row.added_at,
      listing,
      course_title: course?.title || listing?.title || 'Course',
      course_slug: listing?.slug || (course ? withSlug(row.course_id, course.title) : String(row.course_id)),
      thumbnail_url: course?.thumbnail_url || listing?.thumbnail_url || null,
      seller_name: seller?.name || listing?.publisher_name || 'Institution',
      seller_slug: seller?.slug || listing?.publisher_slug || '',
      price,
      currency,
      is_free: (listing?.price_cents || 0) === 0,
      is_available: isAvailable,
      already_owned: isOwned,
    })
  }

  // 4. Group items by seller tenant
  const sellerGroupsMap = new Map<string, SellerCartGroup>()
  for (const item of items) {
    const group = sellerGroupsMap.get(item.seller_tenant_id) || {
      seller_tenant_id: item.seller_tenant_id,
      seller_name: item.seller_name || 'Institution',
      items: [],
      subtotal: 0,
    }
    group.items.push(item)
    if (item.is_available && !item.already_owned) {
      group.subtotal = Math.round((group.subtotal + item.price) * 100) / 100
    }
    sellerGroupsMap.set(item.seller_tenant_id, group)
  }

  const totalAmount = Math.round(totalCents) / 100

  return {
    items,
    item_count: items.length,
    total_amount: totalAmount,
    currency: primaryCurrency,
    is_free_checkout: totalAmount === 0,
    has_unavailable_items: hasUnavailable,
    has_already_owned_items: hasAlreadyOwned,
    grouped_by_seller: Array.from(sellerGroupsMap.values()),
  }
}

/**
 * Adds an approved marketplace course to the buyer's persistent cart.
 * Rejects unapproved, suspended, or already-owned courses.
 */
export async function addToCart(
  userId: string,
  listingId: string
): Promise<{ success: boolean; cartItem?: MarketplaceCartItem; error?: string }> {
  const admin = createAdminClient()

  // 1. Fetch listing and course details
  const { data: listing, error: listErr } = await admin
    .from('marketplace_listings')
    .select('*')
    .eq('listing_id', listingId)
    .single()

  if (listErr || !listing) {
    return { success: false, error: 'Marketplace listing not found.' }
  }

  // 2. Validate listing status: must be approved/revision_pending and published
  if (!['approved', 'revision_pending'].includes(listing.status) || !listing.is_published) {
    return {
      success: false,
      error: `Listing is not available for purchase (current status: ${listing.status}).`,
    }
  }

  // 3. Verify course is published
  const { data: course } = await admin
    .from('courses')
    .select('course_id, status, deleted_at')
    .eq('course_id', listing.course_id)
    .single()

  if (!course || course.status !== 'published' || course.deleted_at) {
    return { success: false, error: 'Source course is not published or has been deleted.' }
  }

  // 4. Verify buyer does not already own the course
  const { data: existingEntitlement } = await admin
    .from('entitlements')
    .select('entitlement_id, status, expires_at')
    .eq('user_id', userId)
    .eq('course_id', listing.course_id)
    .eq('status', 'active')
    .maybeSingle()

  if (existingEntitlement) {
    const isStillActive = !existingEntitlement.expires_at || new Date(existingEntitlement.expires_at).getTime() > Date.now()
    if (isStillActive) {
      return { success: false, error: 'ALREADY_OWNED: You are already enrolled in this course.' }
    }
  }

  // 5. Insert into marketplace_cart_items with deduplication
  const { data: item, error: insertErr } = await admin
    .from('marketplace_cart_items')
    .insert({
      user_id: userId,
      listing_id: listing.listing_id,
      course_id: listing.course_id,
      seller_tenant_id: listing.tenant_id,
      added_at: new Date().toISOString(),
    })
    .select()
    .single()

  if (insertErr) {
    // Unique violation means already in cart
    if (insertErr.code === '23505') {
      return { success: false, error: 'DUPLICATE_ITEM: This course is already in your cart.' }
    }
    return { success: false, error: insertErr.message }
  }

  return {
    success: true,
    cartItem: {
      id: item.id,
      user_id: item.user_id,
      listing_id: item.listing_id,
      course_id: item.course_id,
      seller_tenant_id: item.seller_tenant_id,
      added_at: item.added_at,
      price: Number(listing.price_cents || 0) / 100,
      currency: listing.currency || 'USD',
      is_free: (listing.price_cents || 0) === 0,
      is_available: true,
      already_owned: false,
    },
  }
}

/**
 * Removes an item from the buyer's persistent cart.
 */
export async function removeFromCart(
  userId: string,
  cartItemId: string
): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient()

  const { error } = await admin
    .from('marketplace_cart_items')
    .delete()
    .eq('id', cartItemId)
    .eq('user_id', userId)

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

/**
 * Clears all items from the buyer's persistent cart.
 */
export async function clearCart(userId: string): Promise<{ success: boolean; error?: string }> {
  const admin = createAdminClient()

  const { error } = await admin
    .from('marketplace_cart_items')
    .delete()
    .eq('user_id', userId)

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

/**
 * Returns lightweight count of items in buyer's cart for navigation badges.
 */
export async function getCartCount(userId: string): Promise<number> {
  const admin = createAdminClient()

  const { count, error } = await admin
    .from('marketplace_cart_items')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)

  if (error || typeof count !== 'number') return 0
  return count
}
