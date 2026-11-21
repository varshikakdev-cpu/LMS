import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  requestCustomDomain,
  verifyCustomDomain,
  setPrimaryDomain,
  removeCustomDomain,
} from '@/lib/domains/domain-service'
import { createAdminClient } from '@/lib/supabase/admin'
import { getMockCloudflareSaasClient } from '@/lib/domains/cloudflare-adapter'

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

describe('Domain Lifecycle State Machine & Primary Routing (Milestone 5 Slice 5.2)', () => {
  const tenantId = '00000000-0000-0000-0000-000000000001'
  const actor = { id: 'admin-uuid-1', email: 'admin@academy.edu' }

  beforeEach(() => {
    vi.clearAllMocks()
    getMockCloudflareSaasClient().setMode('auto_verify')
  })

  describe('requestCustomDomain', () => {
    it('registers a new hostname, generates DNS instructions, and audits the request', async () => {
      const mockInsert = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: {
              id: 'domain-1',
              tenant_id: tenantId,
              hostname: 'portal.academy.edu',
              domain_type: 'custom',
              provider: 'cloudflare_saas',
              provider_custom_hostname_id: 'ch_mock_123',
              ownership_status: 'pending',
              dns_status: 'pending',
              ssl_status: 'pending_validation',
              status: 'pending_ownership',
              is_primary: false,
              verification_metadata: {
                ownershipTxtName: '_cf-custom-hostname.portal.academy.edu',
                ownershipTxtValue: 'cf-token-abc',
                sslTxtName: '_ca-token.portal.academy.edu',
                sslTxtValue: 'dcv-token-xyz',
              },
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            error: null,
          }),
        }),
      })

      const mockInsertAudit = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { id: 'audit-1' }, error: null }),
        }),
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockImplementation((table: string) => {
          if (table === 'tenant_domains') {
            return {
              select: vi.fn().mockReturnValue({
                ilike: vi.fn().mockReturnValue({
                  neq: vi.fn().mockReturnValue({
                    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                  }),
                }),
              }),
              insert: mockInsert,
            }
          }
          if (table === 'tenant_audit_logs') return { insert: mockInsertAudit }
          return {}
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await requestCustomDomain(tenantId, 'PORTAL.ACADEMY.EDU', actor)

      expect(res.ok).toBe(true)
      expect(res.domain?.hostname).toBe('portal.academy.edu')
      expect(res.domain?.status).toBe('pending_ownership')
      expect(res.dnsInstructions).toBeDefined()
      expect(res.dnsInstructions?.some((i) => i.type === 'CNAME')).toBe(true)
      expect(res.dnsInstructions?.some((i) => i.purpose === 'ownership_verification')).toBe(true)
    })

    it('rejects registration when hostname is already claimed by another institution', async () => {
      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            ilike: vi.fn().mockReturnValue({
              neq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    id: 'domain-other',
                    tenant_id: '00000000-0000-0000-0000-000000000002', // Foreign tenant
                    hostname: 'portal.academy.edu',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await requestCustomDomain(tenantId, 'portal.academy.edu', actor)
      expect(res.ok).toBe(false)
      expect(res.error).toContain('already claimed by another institution')
    })
  })

  describe('verifyCustomDomain', () => {
    it('advances domain to active status and designates as primary when verified', async () => {
      // First create mock hostname in mock client
      const cfMock = getMockCloudflareSaasClient()
      cfMock.setMode('auto_verify')
      const cfRecord = await cfMock.createCustomHostname('portal.academy.edu')

      const existingDomainRow = {
        id: 'domain-1',
        tenant_id: tenantId,
        hostname: 'portal.academy.edu',
        domain_type: 'custom',
        provider: 'cloudflare_saas',
        provider_custom_hostname_id: cfRecord.id,
        ownership_status: 'pending',
        dns_status: 'pending',
        ssl_status: 'pending_validation',
        status: 'pending_ownership',
        is_primary: false,
        verification_metadata: {},
        failure_reason: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        last_verified_at: null,
      }

      const mockUpdate = vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: {
                ...existingDomainRow,
                ownership_status: 'verified',
                dns_status: 'verified',
                ssl_status: 'active',
                status: 'active',
                is_primary: true,
              },
              error: null,
            }),
          }),
        }),
      })

      const mockInsertAudit = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { id: 'audit-1' }, error: null }),
        }),
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockImplementation((table: string) => {
          if (table === 'tenant_domains') {
            return {
              select: vi.fn().mockReturnValue({
                eq: vi.fn().mockImplementation((col: string) => {
                  if (col === 'id') {
                    return {
                      single: vi.fn().mockResolvedValue({ data: existingDomainRow, error: null }),
                    }
                  }
                  return {
                    eq: vi.fn().mockReturnValue({
                      neq: vi.fn().mockReturnValue({
                        neq: vi.fn().mockResolvedValue({ count: 0 }),
                      }),
                    }),
                  }
                }),
              }),
              update: mockUpdate,
            }
          }
          if (table === 'tenant_audit_logs') return { insert: mockInsertAudit }
          return {}
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await verifyCustomDomain('domain-1', actor)

      expect(res.ok).toBe(true)
      expect(res.readyToActivate).toBe(true)
      expect(res.domain?.status).toBe('active')
      expect(res.domain?.isPrimary).toBe(true)
      expect(mockInsertAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'domain.activated',
        })
      )
    })
  })

  describe('setPrimaryDomain', () => {
    it('refuses to set non-active domain as primary', async () => {
      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'domain-1',
                    tenant_id: tenantId,
                    status: 'pending_ownership',
                    ssl_status: 'pending_validation',
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await setPrimaryDomain(tenantId, 'domain-1', actor)
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Domain must have active SSL')
    })
  })

  describe('removeCustomDomain', () => {
    it('deactivates routing before deleting and audits removal', async () => {
      const existingDomainRow = {
        id: 'domain-1',
        tenant_id: tenantId,
        hostname: 'portal.academy.edu',
        provider_custom_hostname_id: 'ch_mock_123',
        is_primary: true,
        status: 'active',
      }

      const mockUpdate = vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { ...existingDomainRow, status: 'removed', is_primary: false },
              error: null,
            }),
          }),
        }),
      })

      const mockUpdateTenant = vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      })

      const mockInsertAudit = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { id: 'audit-1' }, error: null }),
        }),
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockImplementation((table: string) => {
          if (table === 'tenant_domains') {
            return {
              select: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({ data: existingDomainRow, error: null }),
                  eq: vi.fn().mockReturnValue({
                    neq: vi.fn().mockReturnValue({
                      limit: vi.fn().mockReturnValue({
                        maybeSingle: vi.fn().mockResolvedValue({ data: null }),
                      }),
                    }),
                  }),
                }),
              }),
              update: mockUpdate,
            }
          }
          if (table === 'tenants') return { update: mockUpdateTenant }
          if (table === 'tenant_audit_logs') return { insert: mockInsertAudit }
          return {}
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await removeCustomDomain('domain-1', actor)

      expect(res.ok).toBe(true)
      expect(res.domain?.status).toBe('removed')
      expect(mockUpdateTenant).toHaveBeenCalledWith(
        expect.objectContaining({ domain: null })
      )
      expect(mockInsertAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'domain.removed' })
      )
    })
  })
})
