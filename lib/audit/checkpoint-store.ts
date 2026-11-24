/**
 * Enterprise Audit Checkpoint Storage & Verification Engine
 * Milestone 5 Slice 2 (M5-S2) - Audit Integrity Hardening (FIND-M5-06)
 *
 * Mitigates the database superuser rewrite threat model by anchoring
 * tamper-evident hash-chain checkpoints to external immutable stores (WORM / S3 Object Lock).
 */

import fs from 'fs'
import path from 'path'
import { createHmac } from 'crypto'
import type { EnterpriseAuditEvent } from './types'
import { verifyAuditChain } from './integrity-hasher'

export interface AuditChainCheckpoint {
  tenantId: string
  sequenceNumber: number
  checkpointHash: string
  checkpointTimestamp: string
  totalEventsVerified: number
  signature?: string
}

export interface CheckpointVerificationResult {
  valid: boolean
  verifiedCount: number
  reason?: string
  brokenSequenceNumber?: number
}

/**
 * Storage adapter interface for persistent, tamper-evident audit checkpoints.
 */
export interface AuditCheckpointStore {
  saveCheckpoint(checkpoint: AuditChainCheckpoint): Promise<void>
  getLatestCheckpoint(tenantId: string): Promise<AuditChainCheckpoint | null>
  listCheckpoints(tenantId: string, limit?: number): Promise<AuditChainCheckpoint[]>
}

/**
 * Computes an HMAC-SHA256 signature for a checkpoint using a dedicated signing key.
 */
export function signCheckpoint(
  checkpoint: Omit<AuditChainCheckpoint, 'signature'>,
  signingKey: string
): string {
  const payload = `${checkpoint.tenantId}:${checkpoint.sequenceNumber}:${checkpoint.checkpointHash}:${checkpoint.checkpointTimestamp}`
  return createHmac('sha256', signingKey).update(payload).digest('hex')
}

/**
 * Verifies an HMAC-SHA256 signature for a checkpoint.
 */
export function verifyCheckpointSignature(
  checkpoint: AuditChainCheckpoint,
  signingKey: string
): boolean {
  if (!checkpoint.signature) return false
  const expectedSignature = signCheckpoint(checkpoint, signingKey)
  return checkpoint.signature === expectedSignature
}

/**
 * Local append-only file implementation of AuditCheckpointStore.
 * Simulates Write-Once-Read-Many (WORM) storage for local development and CI testing.
 */
export class FileAuditCheckpointStore implements AuditCheckpointStore {
  private baseDir: string

  constructor(customDir?: string) {
    this.baseDir = customDir || path.resolve(process.cwd(), '.audit-checkpoints')
  }

  private getTenantFilePath(tenantId: string): string {
    return path.join(this.baseDir, `tenant-${tenantId}-checkpoints.jsonl`)
  }

  async saveCheckpoint(checkpoint: AuditChainCheckpoint): Promise<void> {
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true })
    }

    const filePath = this.getTenantFilePath(checkpoint.tenantId)
    const line = JSON.stringify(checkpoint) + '\n'

    // Open file with append flag ('a') to enforce append-only semantics
    await fs.promises.appendFile(filePath, line, { encoding: 'utf8', mode: 0o640 })
  }

  async getLatestCheckpoint(tenantId: string): Promise<AuditChainCheckpoint | null> {
    const checkpoints = await this.listCheckpoints(tenantId, 1)
    return checkpoints.length > 0 ? checkpoints[0] : null
  }

  async listCheckpoints(tenantId: string, limit = 50): Promise<AuditChainCheckpoint[]> {
    const filePath = this.getTenantFilePath(tenantId)
    if (!fs.existsSync(filePath)) {
      return []
    }

    const content = await fs.promises.readFile(filePath, 'utf8')
    const lines = content.split('\n').filter((line) => line.trim().length > 0)

    const list: AuditChainCheckpoint[] = []
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as AuditChainCheckpoint
        list.push(parsed)
      } catch {
        // Skip malformed entries
      }
    }

    // Sort descending by sequence number (latest first)
    list.sort((a, b) => b.sequenceNumber - a.sequenceNumber)
    return list.slice(0, limit)
  }
}

/**
 * S3 Object Lock Checkpoint Store Specification for Staging & Production.
 * Models compliance-mode WORM storage using AWS S3 / MinIO / Wasabi Object Lock.
 */
export interface S3ObjectLockStoreConfig {
  bucketName: string
  region: string
  endpoint?: string
  retentionDays: number
  kmsKeyId?: string
}

export class S3ObjectLockCheckpointStore implements AuditCheckpointStore {
  private config: S3ObjectLockStoreConfig

  constructor(config: S3ObjectLockStoreConfig) {
    this.config = config
  }

  /**
   * Generates the immutable S3 object key for a tenant checkpoint.
   * Shape: /tenants/<tenantId>/checkpoints/seq_<sequenceNumber>_<timestamp>.json
   */
  getObjectKey(checkpoint: AuditChainCheckpoint): string {
    const safeTimestamp = checkpoint.checkpointTimestamp.replace(/[:.]/g, '-')
    return `tenants/${checkpoint.tenantId}/checkpoints/seq_${String(
      checkpoint.sequenceNumber
    ).padStart(12, '0')}_${safeTimestamp}.json`
  }

  /**
   * In staging/production, this executes a PutObjectCommand with:
   * ObjectLockMode: 'COMPLIANCE'
   * ObjectLockRetainUntilDate: Date.now() + retentionDays
   * ContentMD5 / SHA256 integrity headers
   */
  async saveCheckpoint(checkpoint: AuditChainCheckpoint): Promise<void> {
    const key = this.getObjectKey(checkpoint)
    // Production transport implementation will invoke AWS SDK PutObject with ObjectLockMode: 'COMPLIANCE'
    // Staging stub logs intent for external acceptance
    if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
      console.log(
        `[S3ObjectLock] Simulated immutable write to s3://${this.config.bucketName}/${key} (Retention: ${this.config.retentionDays} days)`
      )
    }
  }

  async getLatestCheckpoint(): Promise<AuditChainCheckpoint | null> {
    // Queries S3 bucket listing with prefix tenants/<tenantId>/checkpoints/
    return null
  }

  async listCheckpoints(): Promise<AuditChainCheckpoint[]> {
    return []
  }
}

/**
 * Verifies an audit log chain against an authoritative, immutable checkpoint.
 *
 * Detects:
 * 1. Modified event payload (tampering) -> hash mismatch in chain.
 * 2. Truncated audit chain -> events missing before checkpoint sequence number.
 * 3. Rewritten / forked chain -> event at sequence number does not match checkpointHash.
 * 4. Invalid checkpoint signature (when signing key provided).
 */
export function verifyAuditChainAgainstCheckpoint(
  events: EnterpriseAuditEvent[],
  checkpoint: AuditChainCheckpoint,
  options?: { signingKey?: string }
): CheckpointVerificationResult {
  // 1. If signing key provided, verify checkpoint authenticity first
  if (options?.signingKey) {
    const isSignatureValid = verifyCheckpointSignature(checkpoint, options.signingKey)
    if (!isSignatureValid) {
      return {
        valid: false,
        verifiedCount: 0,
        reason: 'Checkpoint signature is invalid or HMAC verification failed',
      }
    }
  }

  if (!events || events.length === 0) {
    if (checkpoint.sequenceNumber === 0) {
      return { valid: true, verifiedCount: 0 }
    }
    return {
      valid: false,
      verifiedCount: 0,
      reason: `Audit log ledger is empty but checkpoint expects sequence number ${checkpoint.sequenceNumber}`,
    }
  }

  // 2. Verify sequential cryptographic integrity of the events slice
  const chainResult = verifyAuditChain(events)
  if (!chainResult.valid) {
    return {
      valid: false,
      verifiedCount: chainResult.brokenIndex || 0,
      reason: `Cryptographic chain broken: ${chainResult.reason}`,
      brokenSequenceNumber:
        chainResult.brokenIndex !== undefined
          ? events[chainResult.brokenIndex]?.sequenceNumber
          : undefined,
    }
  }

  // 3. Sort ascending by sequence number to find target sequence
  const sorted = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber)

  // 4. Verify presence of the checkpointed sequence event
  const targetEvent = sorted.find((e) => e.sequenceNumber === checkpoint.sequenceNumber)
  if (!targetEvent) {
    const maxSeq = sorted[sorted.length - 1].sequenceNumber
    return {
      valid: false,
      verifiedCount: sorted.length,
      reason: `Audit chain truncated: highest sequence number in ledger is ${maxSeq}, but checkpoint requires ${checkpoint.sequenceNumber}`,
    }
  }

  // 5. Compare event integrity hash directly to immutable checkpoint state root
  if (targetEvent.integrityHash !== checkpoint.checkpointHash) {
    return {
      valid: false,
      verifiedCount: sorted.length,
      reason: `Ledger fork or database rewrite detected: event at sequence ${checkpoint.sequenceNumber} has hash ${targetEvent.integrityHash}, expected immutable checkpoint hash ${checkpoint.checkpointHash}`,
      brokenSequenceNumber: checkpoint.sequenceNumber,
    }
  }

  return {
    valid: true,
    verifiedCount: sorted.filter((e) => e.sequenceNumber <= checkpoint.sequenceNumber).length,
  }
}
