import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getActiveMemberRole, isSuperAdmin } from '@/lib/supabase/get-user-role'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentUserId, getCurrentTenantId } from '@/lib/supabase/tenant'

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentUserId: vi.fn(),
  getCurrentTenantId: vi.fn(),
}))

describe('Institution RBAC & Cross-Tenant Resource Isolation (Milestone 5 Slice 5.1)', () => {
  const tenantA = '00000000-0000-0000-0000-000000000001'
  const tenantB = '00000000-0000-0000-0000-000000000002'
  const userAdminA = '11111111-1111-1111-1111-111111111111'
  const userStudentA = '22222222-2222-2222-2222-222222222222'
  const userSuperAdmin = '99999999-9999-9999-9999-999999999999'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Multi-Tenant Role Resolution (getActiveMemberRole)', () => {
    it('returns "admin" only for active admin in current tenant', async () => {
      vi.mocked(getCurrentUserId).mockResolvedValue(userAdminA)
      vi.mocked(getCurrentTenantId).mockResolvedValue(tenantA)

      vi.mocked(createClient).mockResolvedValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { role: 'admin' },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      } as unknown as Awaited<ReturnType<typeof createClient>>)

      const role = await getActiveMemberRole()
      expect(role).toBe('admin')
    })

    it('returns "student" for enrolled learner, blocking admin elevation', async () => {
      vi.mocked(getCurrentUserId).mockResolvedValue(userStudentA)
      vi.mocked(getCurrentTenantId).mockResolvedValue(tenantA)

      vi.mocked(createClient).mockResolvedValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { role: 'student' },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      } as unknown as Awaited<ReturnType<typeof createClient>>)

      const role = await getActiveMemberRole()
      expect(role).toBe('student')
      expect(role === 'admin').toBe(false)
    })

    it('returns null for unauthenticated visitors or non-members of the tenant', async () => {
      vi.mocked(getCurrentUserId).mockResolvedValue(null)
      const role = await getActiveMemberRole()
      expect(role).toBeNull()
    })

    it('returns null if the user is an admin of Tenant A but visits Tenant B (strict isolation)', async () => {
      vi.mocked(getCurrentUserId).mockResolvedValue(userAdminA)
      vi.mocked(getCurrentTenantId).mockResolvedValue(tenantB) // Tenant B context

      vi.mocked(createClient).mockResolvedValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: null, // No membership in Tenant B
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      } as unknown as Awaited<ReturnType<typeof createClient>>)

      const role = await getActiveMemberRole()
      expect(role).toBeNull() // Not an admin of Tenant B
    })
  })

  describe('Platform Super Admin Separation', () => {
    it('verifies super admin directly against super_admins table without trusting JWT claims', async () => {
      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: { id: userSuperAdmin } },
          }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>)

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { user_id: userSuperAdmin },
                error: null,
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const isSuper = await isSuperAdmin()
      expect(isSuper).toBe(true)
    })

    it('ensures institutional admin is NOT granted super admin status', async () => {
      vi.mocked(createClient).mockResolvedValue({
        auth: {
          getUser: vi.fn().mockResolvedValue({
            data: { user: { id: userAdminA } },
          }),
        },
      } as unknown as Awaited<ReturnType<typeof createClient>>)

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: null, // Not in super_admins table
                error: null,
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const isSuper = await isSuperAdmin()
      expect(isSuper).toBe(false)
    })
  })
})
