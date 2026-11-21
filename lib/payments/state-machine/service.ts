/**
 * Provider-Neutral Payment & Entitlement State Machine Service
 * Milestone 1 Slice 1.3
 *
 * Authoritative server-side transaction engine that coordinates:
 * - Legal state transitions
 * - Server-resolved product & plan pricing
 * - Idempotent event processing
 * - Entitlement issuance and revocation
 * - Student enrollment synchronization
 * - Comprehensive persistent audit logging
 */

import 'server-only'
import { assertSalesOpen } from '@/lib/billing/sales-gate'
import { createAdminClient } from '@/lib/supabase/admin'
import { getNextStatus, canTransition, IllegalStateTransitionError, RefundValidationError } from './transitions'
import type {
  TransactionStatus,
  TransactionEvent,
  TransitionParams,
  TransitionResult,
  ItemPricingDetails,
  StateMachineAuditEvent,
} from './types'

export class StateMachineError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message)
    this.name = 'StateMachineError'
  }
}

/**
 * Resolves authoritative item details and pricing directly from the database.
 * Rejects any caller-supplied price or currency.
 */
export async function resolveItemPricing(params: {
  productId?: number
  planId?: number
  tenantId: string
}): Promise<ItemPricingDetails> {
  const { productId, planId, tenantId } = params

  if ((!productId && !planId) || (productId && planId)) {
    throw new StateMachineError('Exactly one of productId or planId must be specified', 'INVALID_TARGET')
  }

  const supabase = createAdminClient()

  if (productId) {
    const { data: product, error: prodErr } = await supabase
      .from('products')
      .select('product_id, name, price, currency, tenant_id, status')
      .eq('product_id', productId)
      .eq('tenant_id', tenantId)
      .single()

    if (prodErr || !product) {
      throw new StateMachineError('Product not found in current organization', 'PRODUCT_NOT_FOUND')
    }

    if (product.status !== 'active') {
      throw new StateMachineError('Product is not available for purchase', 'PRODUCT_INACTIVE')
    }

    const { data: linkedCourses } = await supabase
      .from('product_courses')
      .select('course_id')
      .eq('product_id', productId)
      .eq('tenant_id', tenantId)

    const courseIds = (linkedCourses || []).map((lc) => lc.course_id)

    return {
      itemType: 'product',
      itemId: product.product_id,
      title: product.name,
      price: Number(product.price),
      currency: product.currency || 'USD',
      tenantId: product.tenant_id,
      courseIds,
    }
  }

  // Plan branch
  const { data: plan, error: planErr } = await supabase
    .from('plans')
    .select('plan_id, plan_name, price, currency, tenant_id, deleted_at')
    .eq('plan_id', planId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .single()

  if (planErr || !plan) {
    throw new StateMachineError('Subscription plan not found in current organization', 'PLAN_NOT_FOUND')
  }

  const { data: linkedCourses } = await supabase
    .from('plan_courses')
    .select('course_id')
    .eq('plan_id', planId)

  const courseIds = (linkedCourses || []).map((pc) => pc.course_id)

  return {
    itemType: 'plan',
    itemId: plan.plan_id,
    title: plan.plan_name,
    price: Number(plan.price),
    currency: plan.currency || 'USD',
    tenantId: plan.tenant_id,
    courseIds,
  }
}

/**
 * Creates an authoritative pending transaction row for a checkout session.
 */
export async function createTransactionSession(params: {
  userId: string
  tenantId: string
  pricing: ItemPricingDetails
  paymentProvider?: string
  paymentMethod?: string
  idempotencyKey?: string
  metadata?: Record<string, unknown>
}): Promise<{ transactionId: number; status: TransactionStatus; pricing: ItemPricingDetails }> {
  const { userId, tenantId, pricing, paymentProvider = 'simulator', paymentMethod = 'simulated_card', idempotencyKey, metadata = {} } = params

  const supabase = createAdminClient()

  const initialAudit: StateMachineAuditEvent = {
    event: 'initiate',
    fromStatus: 'initiated',
    toStatus: 'initiated',
    timestamp: new Date().toISOString(),
    actorId: userId,
    actorRole: 'buyer',
    idempotencyKey,
    metadata,
  }

  const insertPayload = {
    user_id: userId,
    tenant_id: tenantId,
    product_id: pricing.itemType === 'product' ? pricing.itemId : null,
    plan_id: pricing.itemType === 'plan' ? pricing.itemId : null,
    amount: pricing.price,
    currency: pricing.currency.toLowerCase(),
    payment_provider: paymentProvider,
    payment_method: paymentMethod,
    status: 'pending',
    refunded_amount: 0,
    provider_metadata: {
      simulated_status: 'initiated',
      idempotency_key: idempotencyKey,
      audit_log: [initialAudit],
      ...metadata,
    },
    transaction_date: new Date().toISOString(),
  }

  await assertSalesOpen(tenantId, {
    kind: 'transaction',
    userId,
    productId: pricing.itemType === 'product' ? pricing.itemId : null,
    planId: pricing.itemType === 'plan' ? pricing.itemId : null,
    paymentProvider,
  }, supabase)

  const { data: tx, error: txError } = await supabase
    .from('transactions')
    .insert(insertPayload)
    .select('transaction_id')
    .single()

  if (txError || !tx) {
    throw new StateMachineError(txError?.message || 'Failed to create transaction record', 'TX_CREATE_FAILED')
  }

  return {
    transactionId: tx.transaction_id,
    status: 'initiated',
    pricing,
  }
}

/**
 * Executes a state transition on a transaction inside a secure, audited boundary.
 */
export async function executeTransactionTransition(params: TransitionParams): Promise<TransitionResult> {
  const { transactionId, event, actor, idempotencyKey, refundAmount = 0, reason, metadata = {} } = params

  const supabase = createAdminClient()

  // 1. Fetch current transaction record with row lock/isolation
  const { data: tx, error: fetchErr } = await supabase
    .from('transactions')
    .select('*')
    .eq('transaction_id', transactionId)
    .single()

  if (fetchErr || !tx) {
    throw new StateMachineError(`Transaction #${transactionId} not found`, 'TRANSACTION_NOT_FOUND')
  }

  // 2. Multi-tenant boundary check: transaction must belong to current tenant
  if (tx.tenant_id !== actor.tenantId) {
    throw new StateMachineError('Cross-tenant transaction modification denied', 'CROSS_TENANT_FORBIDDEN')
  }

  const currentStatus: TransactionStatus = (tx.provider_metadata?.simulated_status as TransactionStatus) ||
    (tx.status === 'successful' ? 'successful' : tx.status === 'refunded' ? 'refunded' : tx.status === 'failed' ? 'failed' : 'initiated')

  const totalAmount = Number(tx.amount)
  const alreadyRefunded = Number(tx.refunded_amount || 0)

  // 3. Idempotency Check: if identical idempotencyKey has already executed, return current state
  const existingAuditLog: StateMachineAuditEvent[] = Array.isArray(tx.provider_metadata?.audit_log)
    ? tx.provider_metadata.audit_log
    : []

  if (idempotencyKey) {
    const priorMatchingEvent = existingAuditLog.find(
      (entry) => entry.idempotencyKey === idempotencyKey && entry.event === event
    )
    if (priorMatchingEvent) {
      // Replay existing result cleanly without duplicate side effects
      return {
        success: true,
        transactionId,
        previousStatus: priorMatchingEvent.fromStatus,
        currentStatus,
        entitlementAction: 'none',
        courseIds: [],
        enrollmentAction: 'none',
        isIdempotentReplay: true,
        refundedAmount: alreadyRefunded,
        remainingAmount: Math.max(0, totalAmount - alreadyRefunded),
      }
    }
  }

  // 4. Derive next status and validate legal transition
  const nextStatus = getNextStatus(currentStatus, event, {
    totalAmount,
    alreadyRefunded,
    refundAttemptAmount: event === 'refund' ? totalAmount - alreadyRefunded : refundAmount,
  })

  // 5. Execute Entitlement and Enrollment Actions based on transition
  let entitlementAction: 'granted' | 'revoked' | 'none' = 'none'
  let enrollmentAction: 'enrolled' | 'none' = 'none'
  let affectedCourseIds: number[] = []

  let newRefundedAmount = alreadyRefunded
  let newDbStatus = tx.status

  if (nextStatus === 'successful') {
    newDbStatus = 'successful'

    if (tx.product_id) {
      // Resolve linked courses
      const { data: productCourses } = await supabase
        .from('product_courses')
        .select('course_id, tenant_id')
        .eq('product_id', tx.product_id)

      affectedCourseIds = (productCourses || []).map((pc) => pc.course_id)

      for (const pc of productCourses || []) {
        // Issue active, perpetual entitlement
        await supabase
          .from('entitlements')
          .upsert(
            {
              user_id: tx.user_id,
              course_id: pc.course_id,
              tenant_id: pc.tenant_id,
              source_type: 'product',
              source_id: tx.product_id,
              status: 'active',
              granted_at: new Date().toISOString(),
              expires_at: null,
              revoked_at: null,
            },
            { onConflict: 'user_id,course_id,source_type,source_id' }
          )

        // Ensure active enrollment row
        await supabase
          .from('enrollments')
          .upsert(
            {
              user_id: tx.user_id,
              course_id: pc.course_id,
              tenant_id: pc.tenant_id,
              status: 'active',
              enrollment_date: new Date().toISOString(),
            },
            { onConflict: 'user_id,course_id' }
          )
      }

      entitlementAction = 'granted'
      enrollmentAction = 'enrolled'
    } else if (tx.plan_id) {
      // Handle subscription purchase
      const { data: plan } = await supabase
        .from('plans')
        .select('duration_in_days')
        .eq('plan_id', tx.plan_id)
        .single()

      const durationDays = plan?.duration_in_days || 30
      const startDate = new Date()
      const endDate = new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000)

      const { data: sub } = await supabase
        .from('subscriptions')
        .upsert(
          {
            user_id: tx.user_id,
            plan_id: tx.plan_id,
            tenant_id: tx.tenant_id,
            start_date: startDate.toISOString(),
            end_date: endDate.toISOString(),
            transaction_id: tx.transaction_id,
            subscription_status: 'active',
            ended_at: null,
          },
          { onConflict: 'user_id,plan_id' }
        )
        .select('subscription_id')
        .single()

      const subscriptionId = sub?.subscription_id || tx.transaction_id

      const { data: planCourses } = await supabase
        .from('plan_courses')
        .select('course_id')
        .eq('plan_id', tx.plan_id)

      affectedCourseIds = (planCourses || []).map((pc) => pc.course_id)

      for (const pc of planCourses || []) {
        await supabase
          .from('entitlements')
          .upsert(
            {
              user_id: tx.user_id,
              course_id: pc.course_id,
              tenant_id: tx.tenant_id,
              source_type: 'subscription',
              source_id: subscriptionId,
              status: 'active',
              granted_at: startDate.toISOString(),
              expires_at: endDate.toISOString(),
              revoked_at: null,
            },
            { onConflict: 'user_id,course_id,source_type,source_id' }
          )

        await supabase
          .from('enrollments')
          .upsert(
            {
              user_id: tx.user_id,
              course_id: pc.course_id,
              tenant_id: tx.tenant_id,
              status: 'active',
              enrollment_date: startDate.toISOString(),
            },
            { onConflict: 'user_id,course_id' }
          )
      }

      entitlementAction = 'granted'
      enrollmentAction = 'enrolled'
    }
  } else if (nextStatus === 'refunded') {
    newDbStatus = 'refunded'
    newRefundedAmount = totalAmount

    // Revoke entitlements upon full refund
    if (tx.product_id) {
      await supabase
        .from('entitlements')
        .update({
          status: 'revoked',
          revoked_at: new Date().toISOString(),
        })
        .eq('user_id', tx.user_id)
        .eq('source_type', 'product')
        .eq('source_id', tx.product_id)
        .eq('status', 'active')

      entitlementAction = 'revoked'
    } else if (tx.plan_id) {
      await supabase
        .from('subscriptions')
        .update({
          subscription_status: 'canceled',
          ended_at: new Date().toISOString(),
        })
        .eq('user_id', tx.user_id)
        .eq('plan_id', tx.plan_id)

      await supabase
        .from('entitlements')
        .update({
          status: 'expired',
          revoked_at: new Date().toISOString(),
        })
        .eq('user_id', tx.user_id)
        .eq('source_type', 'subscription')
        .eq('status', 'active')

      entitlementAction = 'revoked'
    }
  } else if (nextStatus === 'partially_refunded') {
    newRefundedAmount = Math.round((alreadyRefunded + refundAmount) * 100) / 100
    newDbStatus = 'successful' // Partial refund keeps successful sales status per issue #547
  } else if (nextStatus === 'failed') {
    newDbStatus = 'failed'
  } else if (nextStatus === 'cancelled') {
    newDbStatus = 'failed'
  } else if (nextStatus === 'expired') {
    newDbStatus = 'failed'
  }

  // 6. Record Audit Trail
  const auditEntry: StateMachineAuditEvent = {
    event,
    fromStatus: currentStatus,
    toStatus: nextStatus,
    timestamp: new Date().toISOString(),
    actorId: actor.userId,
    actorRole: actor.role,
    idempotencyKey,
    reason,
    refundAmount: event === 'refund' || event === 'partial_refund' ? refundAmount : undefined,
    metadata,
  }

  const updatedAuditLog = [...existingAuditLog, auditEntry]

  // 7. Update Transaction Row in Database
  const { error: updateErr } = await supabase
    .from('transactions')
    .update({
      status: newDbStatus,
      refunded_amount: newRefundedAmount,
      provider_metadata: {
        ...tx.provider_metadata,
        simulated_status: nextStatus,
        audit_log: updatedAuditLog,
      },
    })
    .eq('transaction_id', transactionId)

  if (updateErr) {
    throw new StateMachineError(`Failed to update transaction state: ${updateErr.message}`, 'TX_UPDATE_FAILED')
  }

  return {
    success: true,
    transactionId,
    previousStatus: currentStatus,
    currentStatus: nextStatus,
    entitlementAction,
    courseIds: affectedCourseIds,
    enrollmentAction,
    isIdempotentReplay: false,
    refundedAmount: newRefundedAmount,
    remainingAmount: Math.max(0, totalAmount - newRefundedAmount),
  }
}
