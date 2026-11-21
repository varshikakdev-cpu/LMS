import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { resolveHostToTenant } from '@/lib/domains/domain-service'
import { cookieDomainForHost } from '@/lib/tenant/cookie-domain'
import { createAdminClient } from '@/lib/supabase/admin'

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

function createChainableQueryMock(resolvedData: unknown = null) {
  const chain: Record<string, unknown> = {}
  chain.select = vi.fn().mockReturnValue(chain)
  chain.ilike = vi.fn().mockReturnValue(chain)
  chain.eq = vi.fn().mockReturnValue(chain)
  chain.neq = vi.fn().mockReturnValue(chain)
  chain.limit = vi.fn().mockReturnValue(chain)
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: resolvedData, error: null })
  chain.single = vi.fn().mockResolvedValue({ data: resolvedData, error: null })
  return chain
}

describe('Domain Security & Trusted Hostname Routing (Milestone 5 Slice 5.2)', () => {
  const activeTenantId = '00000000-0000-0000-0000-000000000001'
  const originalPlatformDomain = process.env.NEXT_PUBLIC_PLATFORM_DOMAIN

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.NEXT_PUBLIC_PLATFORM_DOMAIN = 'preciopana.com'
  })

  afterEach(() => {
    process.env.NEXT_PUBLIC_PLATFORM_DOMAIN = originalPlatformDomain
  })

  describe('resolveHostToTenant Routing Boundaries', () => {
    it('resolves verified active custom domain with active SSL to the active tenant', async () => {
      const mockChain = createChainableQueryMock({
        tenant_id: activeTenantId,
        status: 'active',
        ssl_status: 'active',
        tenants: { id: activeTenantId, status: 'active' },
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await resolveHostToTenant('portal.academy.edu')
      expect(res).not.toBeNull()
      expect(res?.tenantId).toBe(activeTenantId)
      expect(res?.status).toBe('active')
    })

    it('fails closed when domain exists but tenant is disabled or suspended', async () => {
      const mockChain = createChainableQueryMock({
        tenant_id: activeTenantId,
        status: 'active',
        ssl_status: 'active',
        tenants: { id: activeTenantId, status: 'suspended' }, // Suspended school
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await resolveHostToTenant('portal.academy.edu')
      expect(res).toBeNull() // Fails closed
    })

    it('fails closed when domain is not active or SSL is pending', async () => {
      const mockChain = createChainableQueryMock(null)

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await resolveHostToTenant('pending.academy.edu')
      expect(res).toBeNull() // Fails closed
    })

    it('fails closed on unknown hosts', async () => {
      const mockChain = createChainableQueryMock(null)

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue(mockChain),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await resolveHostToTenant('random-unregistered.com')
      expect(res).toBeNull()
    })
  })

  describe('Cookie Domain Isolation (cookieDomainForHost)', () => {
    it('sets shared domain cookie for platform host and platform subdomains', () => {
      // Platform domain: preciopana.com
      const resSubdomain = cookieDomainForHost('mit.preciopana.com')
      expect(resSubdomain).toBe('.preciopana.com')

      const resApex = cookieDomainForHost('preciopana.com')
      expect(resApex).toBe('.preciopana.com')
    })

    it('returns undefined (host-only cookie) for custom domains to satisfy browser security', () => {
      const resCustom = cookieDomainForHost('portal.academy.edu')
      expect(resCustom).toBeUndefined() // Host-only cookie enforced
    })

    it('returns undefined for localhost / loopback', () => {
      expect(cookieDomainForHost('localhost:3000')).toBeUndefined()
      expect(cookieDomainForHost('127.0.0.1:3000')).toBeUndefined()
    })
  })
})
