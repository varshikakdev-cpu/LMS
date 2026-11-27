import { describe, expect, it, afterEach } from 'vitest'
import { generateIssuerKeyPair } from '@/lib/certificates/crypto'
import { ed25519 } from '@noble/curves/ed25519.js'
import { hexToBytes } from '@noble/curves/utils.js'
import { isPaymentSimulatorAllowed } from '@/lib/payments/simulator/guard'
import { isAristotleOfflineSimulationEnabled } from '@/lib/ai/aristotle-modes'
import { FailClosedUnconfiguredAdapter } from '@/lib/ai/rag/provider-adapter'

describe('M8 Platform Release Readiness — Crypto, Simulator Guard & Fail-Closed Contracts', () => {
  const origNodeEnv = process.env.NODE_ENV
  const origSim = process.env.MAKT_ARISTOTLE_OFFLINE_SIMULATION

  afterEach(() => {
    ;(process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv
    if (origSim === undefined) delete process.env.MAKT_ARISTOTLE_OFFLINE_SIMULATION
    else process.env.MAKT_ARISTOTLE_OFFLINE_SIMULATION = origSim
  })

  it('generates valid Ed25519 issuer key pairs and detects tampered credential payloads', () => {
    const kp = generateIssuerKeyPair()
    expect(kp.publicKey).toHaveLength(64)
    expect(kp.privateKey).toHaveLength(64)
    expect(kp.publicKeyMultibase.startsWith('z')).toBe(true)
    expect(kp.publicKeyJwk.kty).toBe('OKP')
    expect(kp.publicKeyJwk.crv).toBe('Ed25519')

    const payload = new TextEncoder().encode(JSON.stringify({ credentialId: 'cert-1', learner: 'u1' }))
    const sig = ed25519.sign(payload, hexToBytes(kp.privateKey))
    expect(ed25519.verify(sig, payload, hexToBytes(kp.publicKey))).toBe(true)

    const tampered = new TextEncoder().encode(JSON.stringify({ credentialId: 'cert-1', learner: 'u2' }))
    expect(ed25519.verify(sig, tampered, hexToBytes(kp.publicKey))).toBe(false)
  })

  it('locks out payment simulator in production environments', () => {
    ;(process.env as Record<string, string | undefined>).NODE_ENV = 'production'
    expect(isPaymentSimulatorAllowed()).toBe(false)
  })

  it('keeps offline AI simulation disabled by default and adapter fail-closed', async () => {
    delete process.env.MAKT_ARISTOTLE_OFFLINE_SIMULATION
    expect(isAristotleOfflineSimulationEnabled()).toBe(false)

    const adapter = new FailClosedUnconfiguredAdapter()
    await expect(
      adapter.generateGroundedReply({ systemPrompt: 's', userQuery: 'q', chunks: [] })
    ).rejects.toThrow()
  })
})
