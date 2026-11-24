/**
 * Asynchronous SIEM Delivery Worker & Dispatcher
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging & SIEM Export
 */

import { createHmac } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { validateSiemEndpointDns } from './ssrf-validator'
import { guardedFetch } from './guarded-fetch'
import type {
  SiemDestinationRecord,
  EnterpriseAuditEvent,
  SiemDeliveryResult,
} from './types'

export const MAX_DELIVERY_ATTEMPTS = 5
const DELIVERY_TIMEOUT_MS = 8000

/**
 * Computes an HMAC-SHA256 signature for the exported payload.
 */
export function computeHmacSignature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

/**
 * Formats an audit event according to the destination SIEM standard.
 */
export function formatSiemPayload(
  destination: Pick<SiemDestinationRecord, 'destinationType' | 'tenantId'>,
  event: EnterpriseAuditEvent
): string {
  if (destination.destinationType === 'splunk_hec') {
    return JSON.stringify({
      time: Math.floor(new Date(event.createdAt).getTime() / 1000),
      host: `tenant-${destination.tenantId}`,
      source: 'makt-audit-stream',
      sourcetype: '_json',
      event,
    })
  }

  // Default: CloudEvents v1.0 standard envelope
  return JSON.stringify({
    specversion: '1.0',
    type: `makt.audit.${event.category}.${event.action}`,
    source: `urn:makt:tenant:${destination.tenantId}`,
    id: event.id,
    time: event.createdAt,
    datacontenttype: 'application/json',
    data: event,
  })
}

/**
 * Delivers a single audit event to the target SIEM destination over TLS.
 */
export async function deliverEventToDestination(
  destination: SiemDestinationRecord,
  event: EnterpriseAuditEvent,
  attempt = 1,
  fetchFn?: typeof fetch
): Promise<SiemDeliveryResult> {
  // Re-verify SSRF before actual outbound socket opening (including DNS resolution)
  const ssrfCheck = await validateSiemEndpointDns(destination.endpointUrl)
  if (!ssrfCheck.valid) {
    return {
      ok: false,
      error: `Outbound SSRF blocked: ${ssrfCheck.reason}`,
      retryable: false,
    }
  }

  const payloadString = formatSiemPayload(destination, event)
  const signature = computeHmacSignature(payloadString, destination.signingSecret)

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'MAKT-Enterprise-Audit-SIEM/1.0',
    'X-Makt-Signature-256': signature,
    'X-Makt-Tenant-Id': destination.tenantId,
    'X-Makt-Event-Id': event.id,
    'X-Makt-Delivery-Attempt': String(attempt),
  }

  if (destination.authSecretMasked && destination.authType === 'bearer_token') {
    // If testing or mocked, authSecret is handled
    headers['Authorization'] = `Bearer ${destination.signingSecret}`
  } else if (destination.destinationType === 'splunk_hec') {
    headers['Authorization'] = `Splunk ${destination.signingSecret}`
  }

  const activeFetch = fetchFn && fetchFn !== fetch ? fetchFn : guardedFetch

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS)

    const res = await activeFetch(destination.endpointUrl, {
      method: 'POST',
      headers,
      body: payloadString,
      signal: controller.signal,
      redirect: 'error',
    })

    clearTimeout(timer)

    if (res.ok) {
      return { ok: true, statusCode: res.status }
    }

    const isRetryable = res.status >= 500 || res.status === 429
    return {
      ok: false,
      statusCode: res.status,
      error: `HTTP ${res.status}: ${res.statusText}`,
      retryable: isRetryable,
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : 'Network failure'
    return {
      ok: false,
      error: `Delivery failed: ${errorMsg}`,
      retryable: true,
    }
  }
}

/**
 * Tests connection to a SIEM destination using a synthetic test ping.
 */
export async function testSiemDestinationConnection(
  destinationId: string,
  tenantId: string,
  fetchFn?: typeof fetch
): Promise<SiemDeliveryResult> {
  const admin = createAdminClient()
  const { data: destination, error } = await admin
    .from('tenant_siem_destinations')
    .select('*')
    .eq('id', destinationId)
    .eq('tenant_id', tenantId)
    .single()

  if (error || !destination) {
    return { ok: false, error: 'Destination not found' }
  }

  const pingEvent: EnterpriseAuditEvent = {
    id: '00000000-0000-0000-0000-000000000000',
    schemaVersion: 1,
    tenantId,
    category: 'security',
    action: 'siem.ping_test',
    actorId: null,
    actorEmail: 'system@makt.io',
    actorType: 'system',
    resourceType: 'siem_destination',
    resourceId: destinationId,
    outcome: 'success',
    reason: 'Manual ping test requested by administrator',
    correlationId: `test-ping-${Date.now()}`,
    traceId: null,
    sourceComponent: 'admin_dashboard',
    details: { ping: true, timestamp: Date.now() },
    ipAddress: null,
    userAgent: 'MAKT Test Ping',
    integrityHash: 'test-hash',
    previousHash: null,
    sequenceNumber: 0,
    classification: 'internal',
    createdAt: new Date().toISOString(),
  }

  const result = await deliverEventToDestination(
    {
      ...destination,
      selectedCategories: (destination.selected_categories as any) || [],
      destinationType: destination.destination_type as any,
      authType: destination.auth_type as any,
      signingSecret: destination.signing_secret,
      failureCount: destination.failure_count,
      lastDeliveryAt: destination.last_delivery_at,
      lastError: destination.last_error,
      tenantId: destination.tenant_id,
      endpointUrl: destination.endpoint_url,
      createdAt: destination.created_at,
      updatedAt: destination.updated_at,
    },
    pingEvent,
    1,
    fetchFn
  )

  return result
}

/**
 * Processes a batch of queued SIEM export items.
 */
export async function processSiemQueueBatch(
  limit = 20,
  fetchFn?: typeof fetch
): Promise<{
  processed: number
  delivered: number
  retried: number
  deadLettered: number
}> {
  const admin = createAdminClient()
  const now = new Date().toISOString()

  // Select items due for processing
  const { data: queueItems, error: queueErr } = await admin
    .from('tenant_siem_export_queue')
    .select('*')
    .in('status', ['pending', 'retry'])
    .lte('next_retry_at', now)
    .order('created_at', { ascending: true })
    .limit(limit)

  if (queueErr || !queueItems || queueItems.length === 0) {
    return { processed: 0, delivered: 0, retried: 0, deadLettered: 0 }
  }

  let delivered = 0
  let retried = 0
  let deadLettered = 0

  for (const item of queueItems) {
    // Load destination
    const { data: dest } = await admin
      .from('tenant_siem_destinations')
      .select('*')
      .eq('id', item.destination_id)
      .single()

    // Load event
    const { data: eventRow } = await admin
      .from('enterprise_audit_events')
      .select('*')
      .eq('id', item.event_id)
      .single()

    if (!dest || dest.status !== 'active' || !eventRow) {
      // Mark as dead letter if destination or event is missing/disabled
      await admin
        .from('tenant_siem_export_queue')
        .update({
          status: 'dead_letter',
          last_error: 'Destination inactive or event not found',
        })
        .eq('id', item.id)
      deadLettered++
      continue
    }

    const domainEvent: EnterpriseAuditEvent = {
      id: eventRow.id,
      schemaVersion: eventRow.schema_version,
      tenantId: eventRow.tenant_id,
      category: eventRow.category as any,
      action: eventRow.action,
      actorId: eventRow.actor_id,
      actorEmail: eventRow.actor_email,
      actorType: eventRow.actor_type as any,
      resourceType: eventRow.resource_type,
      resourceId: eventRow.resource_id,
      outcome: eventRow.outcome as any,
      reason: eventRow.reason,
      correlationId: eventRow.correlation_id,
      traceId: eventRow.trace_id,
      sourceComponent: eventRow.source_component,
      details: (eventRow.details as any) || {},
      ipAddress: eventRow.ip_address,
      userAgent: eventRow.user_agent,
      integrityHash: eventRow.integrity_hash,
      previousHash: eventRow.previous_hash,
      sequenceNumber: Number(eventRow.sequence_number),
      classification: eventRow.classification as any,
      createdAt: eventRow.created_at,
    }

    const attemptNumber = item.attempts + 1
    const delivery = await deliverEventToDestination(
      {
        id: dest.id,
        tenantId: dest.tenant_id,
        name: dest.name,
        destinationType: dest.destination_type as any,
        endpointUrl: dest.endpoint_url,
        authType: dest.auth_type as any,
        selectedCategories: (dest.selected_categories as any) || [],
        status: dest.status as any,
        failureCount: dest.failure_count,
        lastDeliveryAt: dest.last_delivery_at,
        lastError: dest.last_error,
        signingSecret: dest.signing_secret,
        createdAt: dest.created_at,
        updatedAt: dest.updated_at,
      },
      domainEvent,
      attemptNumber,
      fetchFn
    )

    if (delivery.ok) {
      await Promise.all([
        admin
          .from('tenant_siem_export_queue')
          .update({
            status: 'delivered',
            attempts: attemptNumber,
            delivered_at: new Date().toISOString(),
            last_error: null,
          })
          .eq('id', item.id),
        admin
          .from('tenant_siem_destinations')
          .update({
            failure_count: 0,
            last_delivery_at: new Date().toISOString(),
            last_error: null,
          })
          .eq('id', dest.id),
      ])
      delivered++
    } else {
      if (attemptNumber >= MAX_DELIVERY_ATTEMPTS || delivery.retryable === false) {
        await Promise.all([
          admin
            .from('tenant_siem_export_queue')
            .update({
              status: 'dead_letter',
              attempts: attemptNumber,
              last_error: delivery.error || 'Delivery failed permanently',
            })
            .eq('id', item.id),
          admin
            .from('tenant_siem_destinations')
            .update({
              failure_count: dest.failure_count + 1,
              last_error: delivery.error,
              status: dest.failure_count + 1 >= 10 ? 'failing' : dest.status,
            })
            .eq('id', dest.id),
        ])
        deadLettered++
      } else {
        // Exponential backoff: 2^attempt * 30 seconds
        const delayMs = Math.pow(2, attemptNumber) * 30 * 1000
        const nextRetry = new Date(Date.now() + delayMs).toISOString()

        await admin
          .from('tenant_siem_export_queue')
          .update({
            status: 'retry',
            attempts: attemptNumber,
            next_retry_at: nextRetry,
            last_error: delivery.error || 'Transient delivery error',
          })
          .eq('id', item.id)
        retried++
      }
    }
  }

  return {
    processed: queueItems.length,
    delivered,
    retried,
    deadLettered,
  }
}

/**
 * Replays dead-lettered queue events back into active delivery state.
 */
export async function replayDeadLetterQueue(
  tenantId: string,
  destinationId?: string
): Promise<number> {
  const admin = createAdminClient()
  let query = admin
    .from('tenant_siem_export_queue')
    .update({
      status: 'pending',
      attempts: 0,
      next_retry_at: new Date().toISOString(),
      last_error: null,
    })
    .eq('tenant_id', tenantId)
    .eq('status', 'dead_letter')

  if (destinationId) {
    query = query.eq('destination_id', destinationId)
  }

  const { data, error } = await query.select('id')
  if (error) {
    throw new Error(`Failed to replay dead letter queue: ${error.message}`)
  }

  return data?.length || 0
}
