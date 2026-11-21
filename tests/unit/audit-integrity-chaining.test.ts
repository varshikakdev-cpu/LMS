/**
 * Audit Cryptographic Integrity & Hash Chaining Tests
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging
 */

import { describe, it, expect } from 'vitest'
import {
  computeAuditEventHash,
  verifySingleEventHash,
  verifyAuditChain,
  canonicalizeJson,
  GENESIS_HASH,
  type HashableEventPayload,
} from '@/lib/audit/integrity-hasher'
import type { EnterpriseAuditEvent } from '@/lib/audit/types'

describe('Enterprise Audit Cryptographic Integrity Hasher', () => {
  const basePayload: HashableEventPayload = {
    schemaVersion: 1,
    tenantId: '11111111-1111-1111-1111-111111111111',
    category: 'identity',
    action: 'sso.provider.created',
    actorId: '22222222-2222-2222-2222-222222222222',
    actorEmail: 'admin@school.edu',
    actorType: 'admin',
    resourceType: 'sso_provider',
    resourceId: 'provider-123',
    outcome: 'success',
    reason: 'Configured Okta SAML IdP',
    correlationId: 'corr-001',
    traceId: null,
    sourceComponent: 'sso_service',
    details: { providerType: 'saml', domain: 'school.edu' },
    ipAddress: '198.51.100.1',
    userAgent: 'Mozilla/5.0 Chrome',
    classification: 'confidential',
    createdAt: '2026-11-21T10:00:00.000Z',
    previousHash: GENESIS_HASH,
  }

  describe('canonicalizeJson', () => {
    it('produces identical serialized representation regardless of key order', () => {
      const objA = { z: 1, a: 2, m: { y: 10, b: 20 } }
      const objB = { a: 2, m: { b: 20, y: 10 }, z: 1 }

      const canonicalA = JSON.stringify(canonicalizeJson(objA))
      const canonicalB = JSON.stringify(canonicalizeJson(objB))

      expect(canonicalA).toBe(canonicalB)
      expect(canonicalA).toBe('{"a":2,"m":{"b":20,"y":10},"z":1}')
    })
  })

  describe('computeAuditEventHash', () => {
    it('computes a 64-character SHA-256 lowercase hex string', () => {
      const hash = computeAuditEventHash(basePayload)
      expect(hash).toMatch(/^[a-f0-9]{64}$/)
    })

    it('produces identical hash for identical payloads with swapped details keys', () => {
      const payload1 = {
        ...basePayload,
        details: { a: 1, b: 2, c: { x: 'test', y: 'test2' } },
      }
      const payload2 = {
        ...basePayload,
        details: { c: { y: 'test2', x: 'test' }, b: 2, a: 1 },
      }

      const hash1 = computeAuditEventHash(payload1)
      const hash2 = computeAuditEventHash(payload2)

      expect(hash1).toBe(hash2)
    })

    it('changes completely (avalanche effect) when any field is modified', () => {
      const hash1 = computeAuditEventHash(basePayload)
      const hash2 = computeAuditEventHash({
        ...basePayload,
        outcome: 'failure',
      })
      const hash3 = computeAuditEventHash({
        ...basePayload,
        reason: 'Configured Okta SAML IdP.', // trailing period
      })

      expect(hash1).not.toBe(hash2)
      expect(hash1).not.toBe(hash3)
      expect(hash2).not.toBe(hash3)
    })
  })

  describe('verifySingleEventHash', () => {
    it('returns valid: true when stored hash matches content', () => {
      const hash = computeAuditEventHash(basePayload)
      const event: EnterpriseAuditEvent = {
        ...basePayload,
        id: 'event-001',
        category: basePayload.category as any,
        actorType: basePayload.actorType as any,
        outcome: basePayload.outcome as any,
        classification: basePayload.classification as any,
        integrityHash: hash,
        sequenceNumber: 1,
      }

      const result = verifySingleEventHash(event)
      expect(result.valid).toBe(true)
      expect(result.calculatedHash).toBe(hash)
    })

    it('detects tampering and returns valid: false when payload is altered', () => {
      const hash = computeAuditEventHash(basePayload)
      const tamperedEvent: EnterpriseAuditEvent = {
        ...basePayload,
        id: 'event-001',
        category: basePayload.category as any,
        actorType: basePayload.actorType as any,
        outcome: 'denied', // Tampered outcome
        classification: basePayload.classification as any,
        integrityHash: hash, // Old hash preserved
        sequenceNumber: 1,
      }

      const result = verifySingleEventHash(tamperedEvent)
      expect(result.valid).toBe(false)
      expect(result.calculatedHash).not.toBe(tamperedEvent.integrityHash)
    })
  })

  describe('verifyAuditChain (Cryptographic Block Chaining)', () => {
    const payload1: HashableEventPayload = {
      ...basePayload,
      category: 'auth',
      action: 'user.login',
      actorType: 'user',
      previousHash: GENESIS_HASH,
    }
    const hash1 = computeAuditEventHash(payload1)
    const event1: EnterpriseAuditEvent = {
      ...payload1,
      id: 'event-1',
      category: payload1.category as any,
      actorType: payload1.actorType as any,
      outcome: payload1.outcome as any,
      classification: payload1.classification as any,
      integrityHash: hash1,
      sequenceNumber: 1,
      previousHash: GENESIS_HASH,
    }

    it('verifies an unbroken chain of consecutive audit events', () => {
      // Event 2 (Chained to Event 1)
      const payload2: HashableEventPayload = {
        ...basePayload,
        category: 'course',
        action: 'course.published',
        actorType: 'admin',
        outcome: 'success',
        classification: 'public',
        previousHash: hash1,
        createdAt: '2026-11-21T10:05:00.000Z',
      }
      const hash2 = computeAuditEventHash(payload2)
      const event2: EnterpriseAuditEvent = {
        ...payload2,
        id: 'event-2',
        category: payload2.category as any,
        actorType: payload2.actorType as any,
        outcome: payload2.outcome as any,
        classification: payload2.classification as any,
        integrityHash: hash2,
        sequenceNumber: 2,
        previousHash: hash1,
      }

      // Event 3 (Chained to Event 2)
      const payload3: HashableEventPayload = {
        ...basePayload,
        category: 'assessment',
        action: 'exam.graded',
        actorType: 'system',
        outcome: 'success',
        classification: 'internal',
        previousHash: hash2,
        createdAt: '2026-11-21T10:10:00.000Z',
      }
      const hash3 = computeAuditEventHash(payload3)
      const event3: EnterpriseAuditEvent = {
        ...payload3,
        id: 'event-3',
        category: payload3.category as any,
        actorType: payload3.actorType as any,
        outcome: payload3.outcome as any,
        classification: payload3.classification as any,
        integrityHash: hash3,
        sequenceNumber: 3,
        previousHash: hash2,
      }

      const chain = [event1, event2, event3]
      const result = verifyAuditChain(chain)
      expect(result.valid).toBe(true)
    })

    it('fails verification if an event in the chain is modified', () => {
      const payload2: HashableEventPayload = {
        ...basePayload,
        category: 'course',
        action: 'course.published',
        actorType: 'admin',
        outcome: 'success',
        classification: 'public',
        previousHash: hash1,
        createdAt: '2026-11-21T10:05:00.000Z',
      }
      const hash2 = computeAuditEventHash(payload2)
      const event2: EnterpriseAuditEvent = {
        ...payload2,
        id: 'event-2',
        category: payload2.category as any,
        actorType: payload2.actorType as any,
        outcome: 'denied', // TAMPERED!
        classification: payload2.classification as any,
        integrityHash: hash2,
        sequenceNumber: 2,
        previousHash: hash1,
      }

      const chain = [event1, event2]
      const result = verifyAuditChain(chain)
      expect(result.valid).toBe(false)
      expect(result.brokenIndex).toBe(1)
      expect(result.reason).toContain('Hash mismatch')
    })

    it('fails verification if chain linkage is severed (wrong previousHash)', () => {
      const fakePrevHash = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef'
      const payload2: HashableEventPayload = {
        ...basePayload,
        category: 'course',
        action: 'course.published',
        actorType: 'admin',
        outcome: 'success',
        classification: 'public',
        previousHash: fakePrevHash,
        createdAt: '2026-11-21T10:05:00.000Z',
      }
      const hash2 = computeAuditEventHash(payload2)
      const event2: EnterpriseAuditEvent = {
        ...payload2,
        id: 'event-2',
        category: payload2.category as any,
        actorType: payload2.actorType as any,
        outcome: payload2.outcome as any,
        classification: payload2.classification as any,
        integrityHash: hash2,
        sequenceNumber: 2,
        previousHash: fakePrevHash,
      }

      const chain = [event1, event2]
      const result = verifyAuditChain(chain)
      expect(result.valid).toBe(false)
      expect(result.brokenIndex).toBe(1)
      expect(result.reason).toContain('Chain linkage break')
    })
  })
})
