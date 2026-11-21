import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  requestSsoProvider,
  updateSsoProviderStatus,
  removeSsoProvider,
  initiateSsoLogin,
} from '@/lib/sso/sso-service'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordInstitutionAuditEvent } from '@/lib/institution/institution-service'

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

vi.mock('@/lib/institution/institution-service', () => ({
  recordInstitutionAuditEvent: vi.fn().mockResolvedValue({ id: 'audit-1' }),
}))

function createChainableQueryMock(resolvedData: unknown = null) {
  const chain: Record<string, unknown> = {}
  chain.select = vi.fn().mockReturnValue(chain)
  chain.insert = vi.fn().mockReturnValue(chain)
  chain.update = vi.fn().mockReturnValue(chain)
  chain.eq = vi.fn().mockReturnValue(chain)
  chain.neq = vi.fn().mockReturnValue(chain)
  chain.ilike = vi.fn().mockReturnValue(chain)
  chain.contains = vi.fn().mockReturnValue(chain)
  chain.limit = vi.fn().mockReturnValue(chain)
  chain.order = vi.fn().mockReturnValue(chain)
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: resolvedData, error: null })
  chain.single = vi.fn().mockResolvedValue({ data: resolvedData, error: null })
  return chain
}

describe('Enterprise SSO Registry & Lifecycle State Machine (Milestone 5 Slice 5.3)', () => {
  const tenantId = '00000000-0000-0000-0000-000000000001'
  const actor = { id: 'admin-user-1', email: 'admin@academy.edu' }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('requestSsoProvider', () => {
    it('creates an SSO provider in requested state and records audit log', async () => {
      const mockRecord = {
        id: 'provider-uuid-1',
        tenant_id: tenantId,
        provider_id: null,
        provider_name: 'Microsoft Entra ID',
        protocol_type: 'saml',
        issuer: 'https://sts.windows.net/tenant-guid/',
        metadata_url: 'https://login.microsoftonline.com/meta.xml',
        metadata_xml: null,
        email_domains: ['academy.edu'],
        attribute_mapping: { email: 'email', firstName: 'first_name', lastName: 'last_name' },
        provisioning_policy: 'invitation_only',
        status: 'requested',
        failure_reason: null,
        last_verified_at: null,
        created_by: actor.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      const mockChain = createChainableQueryMock(null) // no existing duplicate
      mockChain.single = vi.fn().mockResolvedValue({ data: mockRecord, error: null })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await requestSsoProvider(
        tenantId,
        {
          providerName: 'Microsoft Entra ID',
          issuer: 'https://sts.windows.net/tenant-guid/',
          metadataUrl: 'https://login.microsoftonline.com/meta.xml',
          emailDomains: ['academy.edu'],
          provisioningPolicy: 'invitation_only',
        },
        actor
      )

      expect(res.ok).toBe(true)
      expect(res.provider?.status).toBe('requested')
      expect(res.provider?.emailDomains).toEqual(['academy.edu'])
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'sso.provider_requested',
          resourceType: 'sso_provider',
        })
      )
    })

    it('rejects inbound OIDC requests with explicit boundary guidance', async () => {
      const res = await requestSsoProvider(
        tenantId,
        {
          providerName: 'Okta OIDC',
          protocolType: 'oidc',
          issuer: 'https://school.okta.com',
          emailDomains: ['academy.edu'],
        },
        actor
      )

      expect(res.ok).toBe(false)
      expect(res.error).toContain('Inbound OIDC federation is not currently supported natively')
    })

    it('rejects duplicate issuer for the same tenant', async () => {
      const existing = { id: 'prov-existing', status: 'requested' }
      const mockChain = createChainableQueryMock(existing)

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await requestSsoProvider(
        tenantId,
        {
          providerName: 'Duplicate Entra',
          issuer: 'https://sts.windows.net/tenant-guid/',
          emailDomains: ['academy.edu'],
        },
        actor
      )

      expect(res.ok).toBe(false)
      expect(res.error).toContain('already exists for this institution')
    })
  })

  describe('updateSsoProviderStatus (Privileged Platform Management)', () => {
    it('activates an SSO provider and records audit log', async () => {
      const updatedRecord = {
        id: 'prov-1',
        tenant_id: tenantId,
        provider_id: 'cf8311a2-sso',
        provider_name: 'Entra ID',
        protocol_type: 'saml',
        issuer: 'https://sts.windows.net/tenant-guid/',
        metadata_url: null,
        metadata_xml: null,
        email_domains: ['academy.edu'],
        attribute_mapping: { email: 'email' },
        provisioning_policy: 'invitation_only',
        status: 'active',
        failure_reason: null,
        last_verified_at: new Date().toISOString(),
        created_by: actor.id,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      const mockChain = createChainableQueryMock(updatedRecord)

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await updateSsoProviderStatus('prov-1', 'active', actor, {
        externalProviderId: 'cf8311a2-sso',
      })

      expect(res.ok).toBe(true)
      expect(res.provider?.status).toBe('active')
      expect(res.provider?.providerId).toBe('cf8311a2-sso')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'sso.provider_activated',
        })
      )
    })
  })

  describe('removeSsoProvider', () => {
    it('marks provider as removed and records audit event', async () => {
      const removedRecord = {
        id: 'prov-1',
        tenant_id: tenantId,
        provider_name: 'Retired IdP',
        status: 'removed',
        issuer: 'https://old-idp.school.edu',
        email_domains: ['academy.edu'],
        attribute_mapping: { email: 'email' },
        provisioning_policy: 'invitation_only',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }

      const mockChain = createChainableQueryMock(removedRecord)

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await removeSsoProvider('prov-1', actor)
      expect(res.ok).toBe(true)
      expect(res.provider?.status).toBe('removed')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'sso.provider_removed',
        })
      )
    })
  })

  describe('initiateSsoLogin', () => {
    it('returns SAML login URL for active provider and active tenant', async () => {
      const activeProvider = {
        id: 'prov-active',
        tenant_id: tenantId,
        provider_id: 'supabase-saml-provider-uuid',
        provider_name: 'Okta',
        protocol_type: 'saml',
        issuer: 'https://school.okta.com',
        email_domains: ['academy.edu'],
        status: 'active',
      }

      const activeTenant = { id: tenantId, status: 'active' }

      const mockChain = createChainableQueryMock(activeProvider)
      mockChain.single = vi.fn()
        .mockResolvedValueOnce({ data: activeProvider, error: null }) // for getActiveSsoProvider
        .mockResolvedValueOnce({ data: activeTenant, error: null }) // for tenants lookup

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await initiateSsoLogin(tenantId, 'https://academy.preciopana.com/api/auth/callback')
      expect(res.ok).toBe(true)
      expect(res.url).toBeDefined()
    })
  })
})
