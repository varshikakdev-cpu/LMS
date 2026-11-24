/**
 * Enterprise Audit Service
 * Milestone 5 Slice 5.4 - Centralized Enterprise Audit Logging
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { Database, Json } from '@/lib/database.types'
import {
  sanitizeLogString,
  sanitizeAuditDetails,
} from './privacy-filter'
import {
  computeAuditEventHash,
  verifySingleEventHash,
} from './integrity-hasher'
import type {
  EnterpriseAuditEvent,
  RecordAuditEventInput,
  AuditEventFilters,
  PaginatedAuditEvents,
} from './types'

type DbAuditEvent = Database['public']['Tables']['enterprise_audit_events']['Row']

function mapDbToDomain(row: DbAuditEvent): EnterpriseAuditEvent {
  return {
    id: row.id,
    schemaVersion: row.schema_version,
    tenantId: row.tenant_id,
    category: row.category as EnterpriseAuditEvent['category'],
    action: row.action,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    actorType: row.actor_type as EnterpriseAuditEvent['actorType'],
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    outcome: row.outcome as EnterpriseAuditEvent['outcome'],
    reason: row.reason,
    correlationId: row.correlation_id,
    traceId: row.trace_id,
    sourceComponent: row.source_component,
    details: (row.details as Record<string, unknown>) || {},
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    integrityHash: row.integrity_hash,
    previousHash: row.previous_hash,
    sequenceNumber: Number(row.sequence_number),
    classification: row.classification as EnterpriseAuditEvent['classification'],
    createdAt: row.created_at,
  }
}

/**
 * Records a canonical, tamper-evident audit log event.
 */
export async function recordEnterpriseAuditEvent(
  input: RecordAuditEventInput
): Promise<EnterpriseAuditEvent> {
  const admin = createAdminClient()

  // 1. Fetch latest event for this tenant to establish unbroken hash chain
  const { data: latest } = await admin
    .from('enterprise_audit_events')
    .select('integrity_hash, sequence_number')
    .eq('tenant_id', input.tenantId)
    .order('sequence_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  const previousHash = latest?.integrity_hash ?? null

  // 2. Sanitize all inputs to prevent CRLF injection & redact sensitive credentials
  const sanitizedAction = sanitizeLogString(input.action) || 'unknown.action'
  const sanitizedActorEmail = sanitizeLogString(input.actorEmail)
  const sanitizedResourceType = sanitizeLogString(input.resourceType) || 'unknown'
  const sanitizedResourceId = sanitizeLogString(input.resourceId)
  const sanitizedReason = sanitizeLogString(input.reason)
  const sanitizedCorrelationId = sanitizeLogString(input.correlationId)
  const sanitizedTraceId = sanitizeLogString(input.traceId)
  const sanitizedComponent = sanitizeLogString(input.sourceComponent) || 'web'
  const sanitizedIp = sanitizeLogString(input.ipAddress)
  const sanitizedUserAgent = sanitizeLogString(input.userAgent)
  const sanitizedDetails = sanitizeAuditDetails(input.details)
  const createdAt = new Date().toISOString()
  const actorType = input.actorType || 'user'
  const outcome = input.outcome || 'success'
  const classification = input.classification || 'confidential'

  // 3. Compute SHA-256 integrity hash
  const integrityHash = computeAuditEventHash({
    schemaVersion: 1,
    tenantId: input.tenantId,
    category: input.category,
    action: sanitizedAction,
    actorId: input.actorId ?? null,
    actorEmail: sanitizedActorEmail,
    actorType,
    resourceType: sanitizedResourceType,
    resourceId: sanitizedResourceId,
    outcome,
    reason: sanitizedReason,
    correlationId: sanitizedCorrelationId,
    traceId: sanitizedTraceId,
    sourceComponent: sanitizedComponent,
    details: sanitizedDetails,
    ipAddress: sanitizedIp,
    userAgent: sanitizedUserAgent,
    classification,
    createdAt,
    previousHash,
  })

  // 4. Insert into enterprise_audit_events
  const { data: inserted, error: insertError } = await admin
    .from('enterprise_audit_events')
    .insert({
      schema_version: 1,
      tenant_id: input.tenantId,
      category: input.category,
      action: sanitizedAction,
      actor_id: input.actorId ?? null,
      actor_email: sanitizedActorEmail,
      actor_type: actorType,
      resource_type: sanitizedResourceType,
      resource_id: sanitizedResourceId,
      outcome,
      reason: sanitizedReason,
      correlation_id: sanitizedCorrelationId,
      trace_id: sanitizedTraceId,
      source_component: sanitizedComponent,
      details: sanitizedDetails as Json,
      ip_address: sanitizedIp,
      user_agent: sanitizedUserAgent,
      integrity_hash: integrityHash,
      previous_hash: previousHash,
      classification,
      created_at: createdAt,
    })
    .select()
    .single()

  if (insertError || !inserted) {
    console.error('[audit-service] Failed to persist audit event:', insertError)
    throw new Error(`Failed to record audit event: ${insertError?.message || 'Unknown error'}`)
  }

  const domainEvent = mapDbToDomain(inserted)

  // 5. Enqueue for SIEM export destinations matching this event's category
  try {
    const { data: destinations } = await admin
      .from('tenant_siem_destinations')
      .select('id, selected_categories')
      .eq('tenant_id', input.tenantId)
      .eq('status', 'active')

    if (destinations && destinations.length > 0) {
      const queueEntries = destinations
        .filter((dest) => (dest.selected_categories as string[]).includes(input.category))
        .map((dest) => ({
          tenant_id: input.tenantId,
          destination_id: dest.id,
          event_id: inserted.id,
          status: 'pending' as const,
          attempts: 0,
          next_retry_at: new Date().toISOString(),
        }))

      if (queueEntries.length > 0) {
        await admin.from('tenant_siem_export_queue').insert(queueEntries)
      }
    }
  } catch (queueErr) {
    console.error('[audit-service] Non-blocking error enqueuing SIEM export:', queueErr)
  }

  return domainEvent
}

/**
 * Retrieves paginated audit events for a tenant with rich filtering.
 */
export async function getTenantAuditEvents(
  tenantId: string,
  filters: AuditEventFilters = {}
): Promise<PaginatedAuditEvents> {
  const admin = createAdminClient()
  const limit = Math.min(filters.limit || 50, 100)
  const offset = filters.offset || 0

  let query = admin
    .from('enterprise_audit_events')
    .select('*', { count: 'exact' })
    .eq('tenant_id', tenantId)

  if (filters.category) {
    query = query.eq('category', filters.category)
  }
  if (filters.action) {
    query = query.ilike('action', `%${filters.action}%`)
  }
  if (filters.actorId) {
    query = query.eq('actor_id', filters.actorId)
  }
  if (filters.outcome) {
    query = query.eq('outcome', filters.outcome)
  }
  if (filters.correlationId) {
    query = query.eq('correlation_id', filters.correlationId)
  }
  if (filters.startDate) {
    query = query.gte('created_at', filters.startDate)
  }
  if (filters.endDate) {
    query = query.lte('created_at', filters.endDate)
  }
  if (filters.search) {
    const s = filters.search.trim()
    query = query.or(
      `action.ilike.%${s}%,actor_email.ilike.%${s}%,reason.ilike.%${s}%,resource_type.ilike.%${s}%`
    )
  }

  query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1)

  const { data, count, error } = await query

  if (error) {
    console.error('[audit-service] Failed to query audit events:', error)
    throw new Error(`Failed to query audit events: ${error.message}`)
  }

  const events = (data || []).map(mapDbToDomain)
  const total = count || 0
  const hasMore = offset + events.length < total

  return { events, total, hasMore }
}

/**
 * Verifies cryptographic integrity of a single stored audit event.
 */
export async function verifyAuditRecord(
  eventId: string,
  tenantId: string
): Promise<{ valid: boolean; calculatedHash: string; storedHash: string }> {
  const admin = createAdminClient()

  const { data, error } = await admin
    .from('enterprise_audit_events')
    .select('*')
    .eq('id', eventId)
    .eq('tenant_id', tenantId)
    .single()

  if (error || !data) {
    throw new Error(`Audit event not found: ${error?.message || 'Missing record'}`)
  }

  const event = mapDbToDomain(data)
  return verifySingleEventHash(event)
}

/**
 * Exports audit logs for an institution in JSON or CSV format.
 */
export async function exportAuditLogs(
  tenantId: string,
  format: 'json' | 'csv',
  filters: AuditEventFilters = {}
): Promise<string> {
  const { events } = await getTenantAuditEvents(tenantId, {
    ...filters,
    limit: 1000,
    offset: 0,
  })

  if (format === 'json') {
    return JSON.stringify(events, null, 2)
  }

  // Format as CSV
  const headers = [
    'Timestamp',
    'Sequence',
    'Category',
    'Action',
    'Actor Email',
    'Actor Type',
    'Resource Type',
    'Resource ID',
    'Outcome',
    'Reason',
    'Correlation ID',
    'IP Address',
    'Integrity Hash',
    'Previous Hash',
  ]

  const csvEscape = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return ''
    const str = String(val).replace(/"/g, '""')
    return `"${str}"`
  }

  const rows = events.map((e) => [
    csvEscape(e.createdAt),
    e.sequenceNumber,
    csvEscape(e.category),
    csvEscape(e.action),
    csvEscape(e.actorEmail),
    csvEscape(e.actorType),
    csvEscape(e.resourceType),
    csvEscape(e.resourceId),
    csvEscape(e.outcome),
    csvEscape(e.reason),
    csvEscape(e.correlationId),
    csvEscape(e.ipAddress),
    csvEscape(e.integrityHash),
    csvEscape(e.previousHash),
  ])

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
}

import {
  AuditChainCheckpoint,
  AuditCheckpointStore,
  FileAuditCheckpointStore,
  S3ObjectLockCheckpointStore,
  verifyAuditChainAgainstCheckpoint,
  signCheckpoint,
  verifyCheckpointSignature,
} from './checkpoint-store'

export type { AuditChainCheckpoint, AuditCheckpointStore }
export {
  FileAuditCheckpointStore,
  S3ObjectLockCheckpointStore,
  verifyAuditChainAgainstCheckpoint,
  signCheckpoint,
  verifyCheckpointSignature,
}

/**
 * Creates and anchors a cryptographic checkpoint of the tenant's audit ledger.
 * This addresses the database superuser rewrite threat model (FIND-M5-06)
 * by establishing verifiable periodic state roots that can be anchored externally.
 */
export async function publishAuditChainCheckpoint(
  tenantId: string,
  signingKey?: string,
  store?: AuditCheckpointStore
): Promise<AuditChainCheckpoint> {
  const admin = createAdminClient()

  // 1. Fetch latest verified event in the tenant's chain
  const { data: latestEvent, error: fetchErr } = await admin
    .from('enterprise_audit_events')
    .select('id, sequence_number, integrity_hash, created_at')
    .eq('tenant_id', tenantId)
    .order('sequence_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (fetchErr) {
    throw new Error(`Failed to read latest audit event for checkpoint: ${fetchErr.message}`)
  }

  const sequenceNumber = latestEvent?.sequence_number || 0
  const checkpointHash = latestEvent?.integrity_hash || '0'.repeat(64)
  const checkpointTimestamp = new Date().toISOString()

  let signature: string | undefined
  if (signingKey) {
    const { createHmac } = await import('crypto')
    const payload = `${tenantId}:${sequenceNumber}:${checkpointHash}:${checkpointTimestamp}`
    signature = createHmac('sha256', signingKey).update(payload).digest('hex')
  }

  const checkpoint: AuditChainCheckpoint = {
    tenantId,
    sequenceNumber,
    checkpointHash,
    checkpointTimestamp,
    totalEventsVerified: sequenceNumber,
    signature,
  }

  if (store) {
    await store.saveCheckpoint(checkpoint)
  }

  return checkpoint
}

