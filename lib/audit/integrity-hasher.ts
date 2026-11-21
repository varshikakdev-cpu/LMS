/**
 * Canonical SHA-256 Integrity Hasher & Chain Verifier
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging
 *
 * Implements tamper-evident audit log chaining:
 * H_0 = SHA256(canonical(genesis_event))
 * H_n = SHA256(previous_hash + ":" + canonical(event_n))
 */

import { createHash } from 'crypto'
import type { EnterpriseAuditEvent } from './types'

export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000'

/**
 * Recursively sorts object keys alphabetically to guarantee deterministic JSON serialization.
 */
export function canonicalizeJson(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value
  }

  if (Array.isArray(value)) {
    return value.map(canonicalizeJson)
  }

  const sortedKeys = Object.keys(value as Record<string, unknown>).sort()
  const result: Record<string, unknown> = {}
  for (const key of sortedKeys) {
    result[key] = canonicalizeJson((value as Record<string, unknown>)[key])
  }
  return result
}

export interface HashableEventPayload {
  schemaVersion: number
  tenantId: string
  category: string
  action: string
  actorId: string | null
  actorEmail: string | null
  actorType: string
  resourceType: string
  resourceId: string | null
  outcome: string
  reason: string | null
  correlationId: string | null
  traceId: string | null
  sourceComponent: string
  details: Record<string, unknown>
  ipAddress: string | null
  userAgent: string | null
  classification: string
  createdAt: string
  previousHash: string | null
}

/**
 * Computes canonical SHA-256 integrity hash for an audit event payload.
 */
export function computeAuditEventHash(payload: HashableEventPayload): string {
  const prev = payload.previousHash || GENESIS_HASH

  const canonicalPayload = {
    schemaVersion: payload.schemaVersion,
    tenantId: payload.tenantId,
    category: payload.category,
    action: payload.action,
    actorId: payload.actorId,
    actorEmail: payload.actorEmail,
    actorType: payload.actorType,
    resourceType: payload.resourceType,
    resourceId: payload.resourceId,
    outcome: payload.outcome,
    reason: payload.reason,
    correlationId: payload.correlationId,
    traceId: payload.traceId,
    sourceComponent: payload.sourceComponent,
    details: canonicalizeJson(payload.details),
    ipAddress: payload.ipAddress,
    userAgent: payload.userAgent,
    classification: payload.classification,
    createdAt: payload.createdAt,
    previousHash: prev,
  }

  const canonicalString = JSON.stringify(canonicalizeJson(canonicalPayload))
  return createHash('sha256').update(`${prev}:${canonicalString}`).digest('hex')
}

/**
 * Verifies a single event's stored hash against its calculated hash.
 */
export function verifySingleEventHash(event: EnterpriseAuditEvent): {
  valid: boolean
  calculatedHash: string
  storedHash: string
} {
  const calculated = computeAuditEventHash({
    schemaVersion: event.schemaVersion,
    tenantId: event.tenantId,
    category: event.category,
    action: event.action,
    actorId: event.actorId,
    actorEmail: event.actorEmail,
    actorType: event.actorType,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    outcome: event.outcome,
    reason: event.reason,
    correlationId: event.correlationId,
    traceId: event.traceId,
    sourceComponent: event.sourceComponent,
    details: event.details,
    ipAddress: event.ipAddress,
    userAgent: event.userAgent,
    classification: event.classification,
    createdAt: event.createdAt,
    previousHash: event.previousHash,
  })

  return {
    valid: calculated === event.integrityHash,
    calculatedHash: calculated,
    storedHash: event.integrityHash,
  }
}

/**
 * Validates a sequential chain of audit events for unbroken cryptographic integrity.
 */
export function verifyAuditChain(events: EnterpriseAuditEvent[]): {
  valid: boolean
  brokenIndex?: number
  reason?: string
} {
  if (!events || events.length === 0) {
    return { valid: true }
  }

  // Sort ascending by sequence number / created_at if not already sorted
  const sorted = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber)

  for (let i = 0; i < sorted.length; i++) {
    const current = sorted[i]
    const singleVerification = verifySingleEventHash(current)

    if (!singleVerification.valid) {
      return {
        valid: false,
        brokenIndex: i,
        reason: `Hash mismatch at sequence ${current.sequenceNumber}: stored=${current.integrityHash}, calculated=${singleVerification.calculatedHash}`,
      }
    }

    if (i > 0) {
      const prev = sorted[i - 1]
      if (current.previousHash !== prev.integrityHash) {
        return {
          valid: false,
          brokenIndex: i,
          reason: `Chain linkage break at sequence ${current.sequenceNumber}: previousHash=${current.previousHash} does not match predecessor hash=${prev.integrityHash}`,
        }
      }
    }
  }

  return { valid: true }
}
