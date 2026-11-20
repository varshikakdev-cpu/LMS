/**
 * Issuer Key Management & Cryptographic Lifecycle Service
 * Milestone 3 Slice 3.4
 *
 * Implements:
 * - Server-only Ed25519 signing operations
 * - AES-256-GCM encrypted private-key storage
 * - Key rotation preserving historical key verification
 * - Public key lookup & verification
 * - Signing and tampering audit logs
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import {
  generateIssuerKeyPair,
  encryptPrivateKey,
  decryptPrivateKey,
  getEncryptionKey,
  verifyCredential,
  addProofToCredential,
  type SignatureProof,
  type JsonWebKey,
} from './crypto'

export interface IssuerKeyRecord {
  key_id: string
  key_name: string
  key_type: string
  key_url: string
  public_key: string
  public_key_jwk: JsonWebKey | null
  public_key_multibase: string | null
  private_key_encrypted: string
  is_active: boolean | null
  status: string | null
  tenant_id: string | null
  created_at: string | null
  last_used_at: string | null
  rotated_at: string | null
  revoked_at: string | null
  usage_count: number | null
}

/**
 * Retrieves the currently active issuer key for a tenant (or platform default),
 * or provisions a new active key if none exists.
 */
export async function getOrCreateActiveIssuerKey(
  supabase: SupabaseClient,
  tenantId: string | null,
  appUrl: string
): Promise<IssuerKeyRecord> {
  // Query existing active key
  let query = supabase
    .from('issuer_keys')
    .select('*')
    .eq('is_active', true)
    .is('revoked_at', null)

  if (tenantId) {
    query = query.eq('tenant_id', tenantId)
  } else {
    query = query.is('tenant_id', null)
  }

  const { data: existingKey, error: fetchError } = await query.maybeSingle()

  if (!fetchError && existingKey) {
    return existingKey as unknown as IssuerKeyRecord
  }

  // Provision new key pair
  const keyPair = generateIssuerKeyPair()
  const encryptionKey = getEncryptionKey()
  const privateKeyEncrypted = encryptPrivateKey(keyPair.privateKey, encryptionKey)

  const tempKeyId = crypto.randomUUID()
  const keyUrl = `${appUrl}/api/certificates/keys/${tempKeyId}`

  const insertPayload = {
    key_id: tempKeyId,
    key_name: tenantId ? `Tenant Key (${tenantId})` : 'Platform Default Key',
    key_type: 'Ed25519',
    public_key: keyPair.publicKey,
    public_key_jwk: keyPair.publicKeyJwk,
    public_key_multibase: keyPair.publicKeyMultibase,
    key_url: keyUrl,
    private_key_encrypted: privateKeyEncrypted,
    encryption_algorithm: 'AES-256-GCM',
    is_active: true,
    status: 'active',
    tenant_id: tenantId,
  }

  const { data: newKey, error: insertError } = await supabase
    .from('issuer_keys')
    .insert(insertPayload)
    .select('*')
    .single()

  if (insertError || !newKey) {
    throw new Error(`Failed to provision issuer key: ${insertError?.message || 'Unknown database error'}`)
  }

  return newKey as unknown as IssuerKeyRecord
}

/**
 * Rotates an active key: marks the old key as 'rotated', provisions a fresh active key,
 * and records an audit log. Existing credentials remain verifiable through the old public key.
 */
export async function rotateIssuerKey(
  supabase: SupabaseClient,
  tenantId: string | null,
  appUrl: string,
  actorId?: string
): Promise<{ oldKeyId?: string; newKey: IssuerKeyRecord }> {
  // 1. Find current active key
  let query = supabase
    .from('issuer_keys')
    .select('key_id')
    .eq('is_active', true)
    .is('revoked_at', null)

  if (tenantId) {
    query = query.eq('tenant_id', tenantId)
  } else {
    query = query.is('tenant_id', null)
  }

  const { data: currentKey } = await query.maybeSingle()

  const now = new Date().toISOString()

  // 2. Mark existing key as rotated
  if (currentKey) {
    await supabase
      .from('issuer_keys')
      .update({
        is_active: false,
        status: 'rotated',
        rotated_at: now,
      })
      .eq('key_id', currentKey.key_id)
  }

  // 3. Provision new key
  const newKeyPair = generateIssuerKeyPair()
  const encryptionKey = getEncryptionKey()
  const privateKeyEncrypted = encryptPrivateKey(newKeyPair.privateKey, encryptionKey)
  const newKeyId = crypto.randomUUID()
  const keyUrl = `${appUrl}/api/certificates/keys/${newKeyId}`

  const { data: insertedKey, error: insertErr } = await supabase
    .from('issuer_keys')
    .insert({
      key_id: newKeyId,
      key_name: tenantId ? `Tenant Key ${now}` : `Platform Key ${now}`,
      key_type: 'Ed25519',
      public_key: newKeyPair.publicKey,
      public_key_jwk: newKeyPair.publicKeyJwk,
      public_key_multibase: newKeyPair.publicKeyMultibase,
      key_url: keyUrl,
      private_key_encrypted: privateKeyEncrypted,
      encryption_algorithm: 'AES-256-GCM',
      is_active: true,
      status: 'active',
      tenant_id: tenantId,
    })
    .select('*')
    .single()

  if (insertErr || !insertedKey) {
    throw new Error(`Failed to insert rotated key: ${insertErr?.message}`)
  }

  // 4. Record audit event
  await supabase.from('credential_audit_events').insert({
    tenant_id: tenantId,
    actor_id: actorId ?? null,
    event_type: 'key_rotated',
    metadata: {
      old_key_id: currentKey?.key_id ?? null,
      new_key_id: newKeyId,
      timestamp: now,
    },
  })

  return {
    oldKeyId: currentKey?.key_id,
    newKey: insertedKey as unknown as IssuerKeyRecord,
  }
}

/**
 * Signs a credential using an active or specified issuer key.
 */
export async function signCredentialWithKey(
  credential: object,
  issuerKey: IssuerKeyRecord
): Promise<Record<string, unknown>> {
  const encryptionKey = getEncryptionKey()
  const privateKeyHex = decryptPrivateKey(issuerKey.private_key_encrypted, encryptionKey)

  return addProofToCredential(credential, privateKeyHex, issuerKey.key_url)
}

/**
 * Verifies a credential's cryptographic proof by resolving the historical public key.
 * Distinguishes between verified, tampered, expired/revoked key, or unknown key.
 */
export async function verifyCredentialAuthenticity(
  supabase: SupabaseClient,
  credential: unknown
): Promise<{
  authentic: boolean
  keyFound: boolean
  isKeyRevoked: boolean
  proof?: SignatureProof
  error?: string
}> {
  if (!credential || typeof credential !== 'object') {
    return { authentic: false, keyFound: false, isKeyRevoked: false, error: 'Malformed credential object' }
  }

  const proof = (credential as { proof?: SignatureProof }).proof
  if (
    !proof ||
    (proof.type !== 'DataIntegrityProof' && proof.type !== 'Ed25519Signature2020') ||
    !proof.verificationMethod
  ) {
    return {
      authentic: false,
      keyFound: false,
      isKeyRevoked: false,
      error: 'Missing or unsupported cryptographic proof',
    }
  }

  // Extract key ID from verificationMethod URL (e.g., ".../api/certificates/keys/<keyId>")
  const keyUrl = proof.verificationMethod
  const keyIdMatch = keyUrl.match(/([0-9a-fA-F-]{36})$/)
  const keyId = keyIdMatch ? keyIdMatch[1] : null

  let query = supabase.from('issuer_keys').select('*')
  if (keyId) {
    query = query.or(`key_id.eq.${keyId},key_url.eq.${keyUrl}`)
  } else {
    query = query.eq('key_url', keyUrl)
  }

  const { data: keyRow } = await query.maybeSingle()

  if (!keyRow) {
    return {
      authentic: false,
      keyFound: false,
      isKeyRevoked: false,
      proof,
      error: 'Verification key not found or unknown issuer',
    }
  }

  const isKeyRevoked = !!keyRow.revoked_at || keyRow.status === 'revoked'

  // Verify Ed25519 signature against stored public key
  const isSignatureValid = verifyCredential(credential, keyRow.public_key)

  if (!isSignatureValid) {
    return {
      authentic: false,
      keyFound: true,
      isKeyRevoked,
      proof,
      error: 'Cryptographic signature is invalid or credential payload was tampered',
    }
  }

  return {
    authentic: true,
    keyFound: true,
    isKeyRevoked,
    proof,
  }
}
