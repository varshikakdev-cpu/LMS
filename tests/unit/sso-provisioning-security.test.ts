import { describe, it, expect, vi, beforeEach } from 'vitest'
import { handleSsoUserProvisioning } from '@/lib/sso/provisioning-service'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordInstitutionAuditEvent } from '@/lib/institution/institution-service'

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

vi.mock('@/lib/institution/institution-service', () => ({
  recordInstitutionAuditEvent: vi.fn().mockResolvedValue({ id: 'audit-log-1' }),
}))

interface MockHandlers {
  tenant?: unknown
  ssoProvider?: unknown
  membership?: unknown
  invite?: unknown
  memberCount?: number
  insertedMember?: unknown
}

function createMockAdmin(handlers: MockHandlers) {
  return {
    from: vi.fn((table: string) => {
      const chain: Record<string, unknown> = {}
      chain.select = vi.fn((_cols: unknown, opts?: { count?: string }) => {
        if (opts?.count === 'exact') {
          const countChain: Record<string, unknown> = {}
          countChain.eq = vi.fn(() => countChain)
          countChain.then = (resolve: (val: unknown) => void) =>
            resolve({ count: handlers.memberCount ?? 0, error: null })
          return countChain
        }
        return chain
      })
      chain.insert = vi.fn(() => chain)
      chain.update = vi.fn(() => chain)
      chain.eq = vi.fn(() => chain)
      chain.gt = vi.fn(() => chain)
      chain.neq = vi.fn(() => chain)
      chain.maybeSingle = vi.fn(async () => {
        if (table === 'tenant_sso_providers') return { data: handlers.ssoProvider ?? null, error: null }
        if (table === 'tenant_users') return { data: handlers.membership ?? null, error: null }
        if (table === 'tenant_invitations') return { data: handlers.invite ?? null, error: null }
        return { data: null, error: null }
      })
      chain.single = vi.fn(async () => {
        if (table === 'tenants') return { data: handlers.tenant ?? null, error: null }
        if (table === 'tenant_users') return { data: handlers.insertedMember ?? { id: 'new-id' }, error: null }
        return { data: null, error: null }
      })
      return chain
    }),
  }
}

describe('SSO Authoritative Identity Mapping & Provisioning Security (Milestone 5 Slice 5.3)', () => {
  const tenantId = '00000000-0000-0000-0000-000000000001'
  const authenticatedUser = {
    userId: 'user-auth-123',
    email: 'learner@academy.edu',
    firstName: 'Jane',
    lastName: 'Doe',
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Existing Member Routing & Role Integrity', () => {
    it('allows access for existing active member and preserves authoritative role', async () => {
      vi.mocked(createAdminClient).mockReturnValue(
        createMockAdmin({
          tenant: { id: tenantId, status: 'active', seat_quota: 50 },
          ssoProvider: { id: 'prov-1', tenant_id: tenantId, status: 'active', provisioning_policy: 'invitation_only' },
          membership: { id: 'mem-1', role: 'teacher', status: 'active' },
        }) as unknown as ReturnType<typeof createAdminClient>
      )

      const res = await handleSsoUserProvisioning(tenantId, authenticatedUser)
      expect(res.ok).toBe(true)
      expect(res.role).toBe('teacher')
      expect(res.membershipId).toBe('mem-1')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sso.login_success' })
      )
    })

    it('denies access to suspended/revoked institution members (Cannot bypass ban via SSO)', async () => {
      vi.mocked(createAdminClient).mockReturnValue(
        createMockAdmin({
          tenant: { id: tenantId, status: 'active', seat_quota: 50 },
          ssoProvider: { id: 'prov-1', tenant_id: tenantId, status: 'active', provisioning_policy: 'jit_student' },
          membership: { id: 'mem-banned', role: 'student', status: 'suspended' }, // Banned member
        }) as unknown as ReturnType<typeof createAdminClient>
      )

      const res = await handleSsoUserProvisioning(tenantId, authenticatedUser)
      expect(res.ok).toBe(false)
      expect(res.error).toBe('member_suspended')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sso.access_denied_suspended_member' })
      )
    })

    it('denies access if the entire institution tenant is suspended', async () => {
      vi.mocked(createAdminClient).mockReturnValue(
        createMockAdmin({
          tenant: { id: tenantId, status: 'suspended', max_seats: 50 },
        }) as unknown as ReturnType<typeof createAdminClient>
      )

      const res = await handleSsoUserProvisioning(tenantId, authenticatedUser)
      expect(res.ok).toBe(false)
      expect(res.error).toBe('tenant_suspended')
    })
  })

  describe('Invitation-Only Provisioning Policy', () => {
    it('denies access when user has no pre-existing invitation or membership', async () => {
      vi.mocked(createAdminClient).mockReturnValue(
        createMockAdmin({
          tenant: { id: tenantId, status: 'active', seat_quota: 50 },
          ssoProvider: { id: 'prov-1', tenant_id: tenantId, status: 'active', provisioning_policy: 'invitation_only' },
          membership: null,
          invite: null,
        }) as unknown as ReturnType<typeof createAdminClient>
      )

      const res = await handleSsoUserProvisioning(tenantId, authenticatedUser)
      expect(res.ok).toBe(false)
      expect(res.error).toBe('sso_not_provisioned')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sso.provisioning_rejected_no_invitation' })
      )
    })

    it('consumes invitation and provisions user with invited role', async () => {
      vi.mocked(createAdminClient).mockReturnValue(
        createMockAdmin({
          tenant: { id: tenantId, status: 'active', seat_quota: 50 },
          ssoProvider: { id: 'prov-1', tenant_id: tenantId, status: 'active', provisioning_policy: 'invitation_only' },
          membership: null,
          invite: { id: 'invite-99', role: 'teacher', status: 'pending', expires_at: new Date(Date.now() + 86400000).toISOString() },
          insertedMember: { id: 'new-mem-1' },
        }) as unknown as ReturnType<typeof createAdminClient>
      )

      const res = await handleSsoUserProvisioning(tenantId, authenticatedUser)
      expect(res.ok).toBe(true)
      expect(res.role).toBe('teacher')
      expect(res.membershipId).toBe('new-mem-1')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sso.user_provisioned_via_invitation' })
      )
    })
  })

  describe('Just-In-Time (JIT) Student Provisioning & Seat Quota Enforcement', () => {
    it('denies JIT provisioning when seat quota is exceeded', async () => {
      vi.mocked(createAdminClient).mockReturnValue(
        createMockAdmin({
          tenant: { id: tenantId, status: 'active', seat_quota: 25 },
          ssoProvider: { id: 'prov-1', tenant_id: tenantId, status: 'active', provisioning_policy: 'jit_student' },
          membership: null,
          memberCount: 25, // At capacity
        }) as unknown as ReturnType<typeof createAdminClient>
      )

      const res = await handleSsoUserProvisioning(tenantId, authenticatedUser)
      expect(res.ok).toBe(false)
      expect(res.error).toBe('seat_quota_exceeded')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sso.jit_quota_exceeded' })
      )
    })

    it('provisions user as student when seat quota has capacity (JIT strictly student role)', async () => {
      vi.mocked(createAdminClient).mockReturnValue(
        createMockAdmin({
          tenant: { id: tenantId, status: 'active', seat_quota: 50 },
          ssoProvider: { id: 'prov-1', tenant_id: tenantId, status: 'active', provisioning_policy: 'jit_student' },
          membership: null,
          memberCount: 10, // Capacity available
          insertedMember: { id: 'new-jit-student-id' },
        }) as unknown as ReturnType<typeof createAdminClient>
      )

      const res = await handleSsoUserProvisioning(tenantId, authenticatedUser)
      expect(res.ok).toBe(true)
      expect(res.role).toBe('student') // Authoritatively assigned student
      expect(res.membershipId).toBe('new-jit-student-id')
      expect(recordInstitutionAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'sso.user_provisioned_jit' })
      )
    })
  })
})
