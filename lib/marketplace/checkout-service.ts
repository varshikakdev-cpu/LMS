/**
 * Marketplace Checkout Orchestration Service
 * Milestone 4 Slice 4.3: Cart, Checkout & Entitlement Delivery
 *
 * Implements server-authoritative checkout processing, order state lifecycle,
 * and direct free enrollment execution.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCart } from './cart-service'
import { fulfillMarketplaceOrder } from './fulfillment-service'
import type { MarketplaceOrder, MarketplaceOrderItem } from './types'

export interface CreateOrderParams {
  buyerId: string
  idempotencyKey?: string
}

export interface CreateOrderResult {
  success: boolean
  order?: MarketplaceOrder
  isAlreadyCompleted?: boolean
  error?: string
}

/**
 * Creates an authoritative marketplace order from the buyer's persistent cart.
 * All pricing, currencies, and listings are derived directly from the database.
 * If the order total is $0.00, it fulfills immediately.
 */
export async function createMarketplaceOrder(params: CreateOrderParams): Promise<CreateOrderResult> {
  const { buyerId, idempotencyKey } = params
  const admin = createAdminClient()

  // 1. Idempotency Check: if identical idempotency_key exists, return existing order
  if (idempotencyKey) {
    const { data: existingOrder } = await admin
      .from('marketplace_orders')
      .select('*')
      .eq('buyer_id', buyerId)
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle()

    if (existingOrder) {
      const { data: items } = await admin
        .from('marketplace_order_items')
        .select('*')
        .eq('order_id', existingOrder.id)

      return {
        success: true,
        order: {
          ...existingOrder,
          items: (items || []) as unknown as MarketplaceOrderItem[],
        } as unknown as MarketplaceOrder,
        isAlreadyCompleted: existingOrder.status === 'completed',
      }
    }
  }

  // 2. Resolve authoritative cart contents
  const cart = await getCart(buyerId)

  if (cart.items.length === 0) {
    return { success: false, error: 'Cannot checkout an empty shopping cart.' }
  }

  // 3. Block checkout if any item is unavailable or already owned
  if (cart.has_unavailable_items) {
    return {
      success: false,
      error: 'UNAVAILABLE_ITEMS_DETECTED: One or more courses in your cart are no longer published or available.',
    }
  }

  if (cart.has_already_owned_items) {
    return {
      success: false,
      error: 'ALREADY_OWNED_ITEMS_DETECTED: You are already enrolled in one or more courses in your cart.',
    }
  }

  // 4. Calculate integer minor currency units (cents) to eliminate float rounding errors
  let totalMinorUnits = 0
  const orderItemsData: Array<{
    listing_id: string
    course_id: number
    seller_tenant_id: string
    seller_id: string | null
    price: number
    currency: string
  }> = []

  for (const item of cart.items) {
    const listing = item.listing
    if (!listing) {
      return { success: false, error: `Listing metadata missing for item ${item.listing_id}` }
    }

    const priceCents = listing.price_cents || 0
    totalMinorUnits += priceCents

    orderItemsData.push({
      listing_id: item.listing_id,
      course_id: item.course_id,
      seller_tenant_id: item.seller_tenant_id,
      seller_id: listing.author_id || null,
      price: Math.round(priceCents) / 100,
      currency: listing.currency || 'USD',
    })
  }

  const totalAmount = Math.round(totalMinorUnits) / 100
  const isFree = totalAmount === 0

  // 5. Generate distinct order number e.g. ORD-20261122-XXXXX
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase()
  const orderNumber = `ORD-${dateStr}-${randomSuffix}`

  const initialStatus = isFree ? 'processing' : 'awaiting_payment'

  // 6. Insert Order
  const { data: orderRow, error: orderErr } = await admin
    .from('marketplace_orders')
    .insert({
      order_number: orderNumber,
      buyer_id: buyerId,
      status: initialStatus,
      currency: cart.currency || 'USD',
      total_amount: totalAmount,
      total_minor_units: totalMinorUnits,
      is_free: isFree,
      idempotency_key: idempotencyKey || null,
      metadata: {
        item_count: orderItemsData.length,
        created_via: 'marketplace_cart',
      },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .select()
    .single()

  if (orderErr || !orderRow) {
    return { success: false, error: orderErr?.message || 'Failed to create order record.' }
  }

  // 7. Insert Order Items
  const itemsToInsert = orderItemsData.map((item) => ({
    order_id: orderRow.id,
    listing_id: item.listing_id,
    course_id: item.course_id,
    seller_tenant_id: item.seller_tenant_id,
    seller_id: item.seller_id,
    price: item.price,
    currency: item.currency,
    status: 'pending',
  }))

  const { data: insertedItems, error: itemsErr } = await admin
    .from('marketplace_order_items')
    .insert(itemsToInsert)
    .select()

  if (itemsErr || !insertedItems) {
    return { success: false, error: itemsErr?.message || 'Failed to create order items.' }
  }

  // 8. If order is $0.00 (free), fulfill immediately!
  if (isFree) {
    const fulfillmentRes = await fulfillMarketplaceOrder({ orderId: orderRow.id })
    if (!fulfillmentRes.success) {
      return { success: false, error: fulfillmentRes.error || 'Failed to fulfill free enrollment.' }
    }

    const { data: updatedOrder } = await admin
      .from('marketplace_orders')
      .select('*')
      .eq('id', orderRow.id)
      .single()

    return {
      success: true,
      order: {
        ...updatedOrder,
        items: insertedItems as unknown as MarketplaceOrderItem[],
      } as unknown as MarketplaceOrder,
      isAlreadyCompleted: true,
    }
  }

  return {
    success: true,
    order: {
      ...orderRow,
      items: insertedItems as unknown as MarketplaceOrderItem[],
    } as unknown as MarketplaceOrder,
    isAlreadyCompleted: false,
  }
}

/**
 * Fetches an order and its items, verifying buyer ownership or super-admin privilege.
 */
export async function getMarketplaceOrder(
  orderId: string,
  buyerId: string
): Promise<MarketplaceOrder | null> {
  const admin = createAdminClient()

  const { data: order, error } = await admin
    .from('marketplace_orders')
    .select('*')
    .eq('id', orderId)
    .single()

  if (error || !order) return null

  // Ensure caller is the buyer or super admin
  if (order.buyer_id !== buyerId) {
    const { data: superAdmin } = await admin
      .from('super_admins')
      .select('id')
      .eq('user_id', buyerId)
      .maybeSingle()

    if (!superAdmin) return null
  }

  const { data: items } = await admin
    .from('marketplace_order_items')
    .select('*')
    .eq('order_id', orderId)

  // Enrich with course title and seller name
  const courseIds = (items || []).map((i) => i.course_id)
  const tenantIds = (items || []).map((i) => i.seller_tenant_id)

  const [coursesRes, tenantsRes] = await Promise.all([
    admin.from('courses').select('course_id, title').in('course_id', courseIds),
    admin.from('tenants').select('id, name').in('id', tenantIds).limit(100),
  ])

  const courseTitleMap = new Map((coursesRes.data || []).map((c) => [c.course_id, c.title]))
  const tenantNameMap = new Map((tenantsRes.data || []).map((t) => [t.id, t.name]))

  const enrichedItems: MarketplaceOrderItem[] = (items || []).map((i) => ({
    ...i,
    course_title: courseTitleMap.get(i.course_id) || 'Course',
    seller_name: tenantNameMap.get(i.seller_tenant_id) || 'Institution',
  }))

  return {
    ...order,
    items: enrichedItems,
  } as unknown as MarketplaceOrder
}
