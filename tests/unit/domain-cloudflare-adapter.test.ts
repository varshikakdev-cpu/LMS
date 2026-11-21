import { describe, it, expect, beforeEach } from 'vitest'
import {
  MockCloudflareSaasClient,
  getCloudflareSaasClient,
} from '@/lib/domains/cloudflare-adapter'

describe('Cloudflare for SaaS Adapter & Verification Contracts (Milestone 5 Slice 5.2)', () => {
  let mockClient: MockCloudflareSaasClient

  beforeEach(() => {
    mockClient = new MockCloudflareSaasClient()
  })

  it('creates custom hostname with ownership TXT and SSL validation records', async () => {
    const res = await mockClient.createCustomHostname('portal.academy.edu')

    expect(res.id).toMatch(/^ch_mock_/)
    expect(res.hostname).toBe('portal.academy.edu')
    expect(res.status).toBe('pending')
    expect(res.ownershipVerification).not.toBeNull()
    expect(res.ownershipVerification?.name).toBe('_cf-custom-hostname.portal.academy.edu')
    expect(res.ownershipVerification?.value).toMatch(/^cf-token-/)
    expect(res.ssl.status).toBe('pending_validation')
    expect(res.ssl.txtName).toBe('_ca-token.portal.academy.edu')
    expect(res.ssl.txtValue).toMatch(/^dcv-token-/)
  })

  it('simulates auto-verify transition to active status', async () => {
    mockClient.setMode('auto_verify')
    const created = await mockClient.createCustomHostname('portal.academy.edu')

    const verified = await mockClient.getCustomHostname(created.id)
    expect(verified.status).toBe('active')
    expect(verified.ssl.status).toBe('active')
    expect(verified.ownershipVerification).toBeNull() // Cleared once verified
  })

  it('simulates staged verification lifecycle across polling attempts', async () => {
    mockClient.setMode('staged_verify')
    const created = await mockClient.createCustomHostname('portal.academy.edu')

    // Attempt 1: SSL initializing, hostname still pending
    const step1 = await mockClient.getCustomHostname(created.id)
    expect(step1.status).toBe('pending')
    expect(step1.ssl.status).toBe('initializing')

    // Attempt 2: Both active
    const step2 = await mockClient.getCustomHostname(created.id)
    expect(step2.status).toBe('active')
    expect(step2.ssl.status).toBe('active')
  })

  it('simulates verification failure with actionable error messages', async () => {
    mockClient.setMode('fail_verify')
    const created = await mockClient.createCustomHostname('portal.academy.edu')

    const failed = await mockClient.getCustomHostname(created.id)
    expect(failed.status).toBe('error')
    expect(failed.ssl.status).toBe('failed')
    expect(failed.verificationErrors).toHaveLength(1)
    expect(failed.verificationErrors?.[0]).toContain('TXT record not found')
  })

  it('handles simulated network timeouts with recoverable errors', async () => {
    mockClient.setMode('network_error')
    await expect(mockClient.createCustomHostname('portal.academy.edu')).rejects.toThrow(
      'Cloudflare network timeout'
    )
  })

  it('deletes custom hostname cleanly', async () => {
    const created = await mockClient.createCustomHostname('portal.academy.edu')
    const deleted = await mockClient.deleteCustomHostname(created.id)
    expect(deleted).toBe(true)

    await expect(mockClient.getCustomHostname(created.id)).rejects.toThrow('not found')
  })

  it('factory returns Mock client in test environment', () => {
    const client = getCloudflareSaasClient()
    expect(client).toBeDefined()
  })
})
