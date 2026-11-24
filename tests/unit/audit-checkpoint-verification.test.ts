/**
 * Unit Tests for Audit Checkpoint Verification & Storage Engine
 * Milestone 5 Slice 2 (M5-S2) - Audit Integrity Hardening (FIND-M5-06)
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import path from 'path'
import os from 'os'
import {
  FileAuditCheckpointStore,
  signCheckpoint,
  verifyCheckpointSignature,
  verifyAuditChainAgainstCheckpoint,
  type AuditChainCheckpoint,
} from '@/lib/audit/checkpoint-store'
import {
  computeAuditEventHash,
  GENESIS_HASH,
  type HashableEventPayload,
} from '@/lib/audit/integrity-hasher'
import type { EnterpriseAuditEvent } from '@/lib/audit/types'

describe('Enterprise Audit Checkpoint Verification & Storage (FIND-M5-06)', () => {
  const tenantId = '00000000-1111-2222-3333-444444444444'
  const signingKey = 'test-audit-checkpoint-secret-key-32bytes!'
  let tempDir: string
  let store: FileAuditCheckpointStore

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-checkpoints-test-'))
    store = new FileAuditCheckpointStore(tempDir)
  })

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  // Helper to build a valid sequential chain of mock audit events
  function createMockChain(count: number): EnterpriseAuditEvent[] {
    const chain: EnterpriseAuditEvent[] = []
    let prevHash = GENESIS_HASH

    for (let i = 1; i <= count; i++) {
      const payload: HashableEventPayload = {
        schemaVersion: 1,
        tenantId,
        category: 'auth',
        action: `user.action.${i}`,
        actorId: `usr-${i}`,
        actorEmail: `user${i}@institution.edu`,
        actorType: 'user',
        resourceType: 'course',
        resourceId: `course-${i}`,
        outcome: 'success',
        reason: `Completed operation ${i}`,
        correlationId: `corr-${i}`,
        traceId: null,
        sourceComponent: 'lms_core',
        details: { step: i },
        ipAddress: '198.51.100.1',
        userAgent: 'Mozilla/5.0 Vitest',
        classification: 'confidential',
        createdAt: new Date(1700000000000 + i * 1000).toISOString(),
        previousHash: prevHash,
      }

      const hash = computeAuditEventHash(payload)
      const event: EnterpriseAuditEvent = {
        ...payload,
        id: `evt-uuid-${i}`,
        category: payload.category as EnterpriseAuditEvent['category'],
        actorType: payload.actorType as EnterpriseAuditEvent['actorType'],
        outcome: payload.outcome as EnterpriseAuditEvent['outcome'],
        classification: payload.classification as EnterpriseAuditEvent['classification'],
        integrityHash: hash,
        sequenceNumber: i,
        previousHash: prevHash,
      }

      chain.push(event)
      prevHash = hash
    }

    return chain
  }

  describe('HMAC Checkpoint Signing & Verification', () => {
    it('generates deterministic HMAC signature for checkpoint', () => {
      const checkpoint: Omit<AuditChainCheckpoint, 'signature'> = {
        tenantId,
        sequenceNumber: 10,
        checkpointHash: 'a'.repeat(64),
        checkpointTimestamp: '2026-11-24T12:00:00.000Z',
        totalEventsVerified: 10,
      }

      const sig1 = signCheckpoint(checkpoint, signingKey)
      const sig2 = signCheckpoint(checkpoint, signingKey)

      expect(sig1).toBe(sig2)
      expect(sig1).toMatch(/^[a-f0-9]{64}$/)
    })

    it('verifies valid signature successfully', () => {
      const checkpointData: Omit<AuditChainCheckpoint, 'signature'> = {
        tenantId,
        sequenceNumber: 5,
        checkpointHash: 'b'.repeat(64),
        checkpointTimestamp: '2026-11-24T12:30:00.000Z',
        totalEventsVerified: 5,
      }
      const signature = signCheckpoint(checkpointData, signingKey)
      const checkpoint: AuditChainCheckpoint = { ...checkpointData, signature }

      expect(verifyCheckpointSignature(checkpoint, signingKey)).toBe(true)
    })

    it('rejects tampered checkpoint signature if fields are altered', () => {
      const checkpointData: Omit<AuditChainCheckpoint, 'signature'> = {
        tenantId,
        sequenceNumber: 5,
        checkpointHash: 'b'.repeat(64),
        checkpointTimestamp: '2026-11-24T12:30:00.000Z',
        totalEventsVerified: 5,
      }
      const signature = signCheckpoint(checkpointData, signingKey)

      // Tamper sequence number
      const tamperedSeq: AuditChainCheckpoint = {
        ...checkpointData,
        sequenceNumber: 6,
        signature,
      }
      expect(verifyCheckpointSignature(tamperedSeq, signingKey)).toBe(false)

      // Tamper state root hash
      const tamperedHash: AuditChainCheckpoint = {
        ...checkpointData,
        checkpointHash: 'c'.repeat(64),
        signature,
      }
      expect(verifyCheckpointSignature(tamperedHash, signingKey)).toBe(false)

      // Tamper timestamp
      const tamperedTime: AuditChainCheckpoint = {
        ...checkpointData,
        checkpointTimestamp: '2026-11-24T13:00:00.000Z',
        signature,
      }
      expect(verifyCheckpointSignature(tamperedTime, signingKey)).toBe(false)
    })
  })

  describe('FileAuditCheckpointStore (Append-Only Simulation)', () => {
    it('appends and reads checkpoints in descending sequence order', async () => {
      const cp1: AuditChainCheckpoint = {
        tenantId,
        sequenceNumber: 10,
        checkpointHash: '1'.repeat(64),
        checkpointTimestamp: '2026-11-24T10:00:00.000Z',
        totalEventsVerified: 10,
      }
      const cp2: AuditChainCheckpoint = {
        tenantId,
        sequenceNumber: 20,
        checkpointHash: '2'.repeat(64),
        checkpointTimestamp: '2026-11-24T11:00:00.000Z',
        totalEventsVerified: 20,
      }

      await store.saveCheckpoint(cp1)
      await store.saveCheckpoint(cp2)

      const latest = await store.getLatestCheckpoint(tenantId)
      expect(latest).not.toBeNull()
      expect(latest?.sequenceNumber).toBe(20)
      expect(latest?.checkpointHash).toBe('2'.repeat(64))

      const all = await store.listCheckpoints(tenantId)
      expect(all).toHaveLength(2)
      expect(all[0].sequenceNumber).toBe(20)
      expect(all[1].sequenceNumber).toBe(10)
    })

    it('returns empty list and null latest for unknown tenant', async () => {
      const latest = await store.getLatestCheckpoint('unknown-tenant-id')
      expect(latest).toBeNull()

      const list = await store.listCheckpoints('unknown-tenant-id')
      expect(list).toEqual([])
    })
  })

  describe('verifyAuditChainAgainstCheckpoint', () => {
    it('validates authentic unbroken chain up to checkpoint state root', () => {
      const chain = createMockChain(10)
      const targetEvent = chain[9] // sequence 10

      const checkpointData = {
        tenantId,
        sequenceNumber: 10,
        checkpointHash: targetEvent.integrityHash,
        checkpointTimestamp: new Date().toISOString(),
        totalEventsVerified: 10,
      }
      const signature = signCheckpoint(checkpointData, signingKey)
      const checkpoint: AuditChainCheckpoint = { ...checkpointData, signature }

      const result = verifyAuditChainAgainstCheckpoint(chain, checkpoint, { signingKey })
      expect(result.valid).toBe(true)
      expect(result.verifiedCount).toBe(10)
      expect(result.reason).toBeUndefined()
    })

    it('detects payload tampering within the chain', () => {
      const chain = createMockChain(10)
      // Tamper event 5 payload
      chain[4].outcome = 'denied'

      const checkpoint: AuditChainCheckpoint = {
        tenantId,
        sequenceNumber: 10,
        checkpointHash: chain[9].integrityHash,
        checkpointTimestamp: new Date().toISOString(),
        totalEventsVerified: 10,
      }

      const result = verifyAuditChainAgainstCheckpoint(chain, checkpoint)
      expect(result.valid).toBe(false)
      expect(result.reason).toContain('Cryptographic chain broken')
      expect(result.brokenSequenceNumber).toBe(5)
    })

    it('detects chain truncation where trailing events are missing', () => {
      const fullChain = createMockChain(10)
      const checkpoint: AuditChainCheckpoint = {
        tenantId,
        sequenceNumber: 10,
        checkpointHash: fullChain[9].integrityHash,
        checkpointTimestamp: new Date().toISOString(),
        totalEventsVerified: 10,
      }

      // Truncate chain to sequence 7
      const truncatedChain = fullChain.slice(0, 7)

      const result = verifyAuditChainAgainstCheckpoint(truncatedChain, checkpoint)
      expect(result.valid).toBe(false)
      expect(result.reason).toContain('Audit chain truncated')
      expect(result.reason).toContain('requires 10')
    })

    it('detects database superuser rewrite / ledger fork (divergent hash)', () => {
      const originalChain = createMockChain(10)
      const immutableCheckpoint: AuditChainCheckpoint = {
        tenantId,
        sequenceNumber: 10,
        checkpointHash: originalChain[9].integrityHash, // Hash from before DB rewrite
        checkpointTimestamp: new Date().toISOString(),
        totalEventsVerified: 10,
      }

      // Attacker rewrites event 3 and recalculates all hashes from sequence 3 to 10
      const rewrittenChain = createMockChain(10)
      rewrittenChain[2].reason = 'Superuser modified reason'
      // Recalculate hash for 3 and cascade down to 10
      for (let i = 2; i < rewrittenChain.length; i++) {
        const prev = i === 0 ? GENESIS_HASH : rewrittenChain[i - 1].integrityHash
        rewrittenChain[i].previousHash = prev
        rewrittenChain[i].integrityHash = computeAuditEventHash({
          schemaVersion: rewrittenChain[i].schemaVersion,
          tenantId: rewrittenChain[i].tenantId,
          category: rewrittenChain[i].category,
          action: rewrittenChain[i].action,
          actorId: rewrittenChain[i].actorId,
          actorEmail: rewrittenChain[i].actorEmail,
          actorType: rewrittenChain[i].actorType,
          resourceType: rewrittenChain[i].resourceType,
          resourceId: rewrittenChain[i].resourceId,
          outcome: rewrittenChain[i].outcome,
          reason: rewrittenChain[i].reason,
          correlationId: rewrittenChain[i].correlationId,
          traceId: rewrittenChain[i].traceId,
          sourceComponent: rewrittenChain[i].sourceComponent,
          details: rewrittenChain[i].details,
          ipAddress: rewrittenChain[i].ipAddress,
          userAgent: rewrittenChain[i].userAgent,
          classification: rewrittenChain[i].classification,
          createdAt: rewrittenChain[i].createdAt,
          previousHash: prev,
        })
      }

      // Although the internal chain is self-consistent, it will fail against the external checkpoint!
      const result = verifyAuditChainAgainstCheckpoint(rewrittenChain, immutableCheckpoint)
      expect(result.valid).toBe(false)
      expect(result.reason).toContain('Ledger fork or database rewrite detected')
      expect(result.brokenSequenceNumber).toBe(10)
    })

    it('rejects verification if checkpoint HMAC signature fails', () => {
      const chain = createMockChain(5)
      const checkpoint: AuditChainCheckpoint = {
        tenantId,
        sequenceNumber: 5,
        checkpointHash: chain[4].integrityHash,
        checkpointTimestamp: new Date().toISOString(),
        totalEventsVerified: 5,
        signature: 'invalid-or-forged-hmac-signature-hex-string-00000000000000000000',
      }

      const result = verifyAuditChainAgainstCheckpoint(chain, checkpoint, { signingKey })
      expect(result.valid).toBe(false)
      expect(result.reason).toContain('Checkpoint signature is invalid')
    })
  })
})
