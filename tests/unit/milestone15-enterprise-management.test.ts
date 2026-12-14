import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockGetUser = vi.fn()
const mockGetActiveMemberRole = vi.fn()
const mockIsSuperAdmin = vi.fn()
const mockGetCurrentTenantId = vi.fn()
const mockGetInstitutionOverview = vi.fn()
const mockUpdateInstitutionDepartments = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
  }),
}))
vi.mock('@/lib/supabase/get-user-role', () => ({
  getActiveMemberRole: mockGetActiveMemberRole,
  isSuperAdmin: mockIsSuperAdmin,
}))
vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentTenantId: mockGetCurrentTenantId,
}))
vi.mock('@/lib/institution/institution-service', () => ({
  getInstitutionOverview: mockGetInstitutionOverview,
  updateInstitutionDepartments: mockUpdateInstitutionDepartments,
}))

describe('Milestone 15 — Enterprise & Institutional Management', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetUser.mockResolvedValue({ data: { user: { id: 'admin-1', email: 'admin@inst.edu' } } })
    mockGetActiveMemberRole.mockResolvedValue('admin')
    mockIsSuperAdmin.mockResolvedValue(false)
    mockGetCurrentTenantId.mockResolvedValue('tenant-1')
    mockGetInstitutionOverview.mockResolvedValue({ tenantId: 'tenant-1', departments: [] })
    mockUpdateInstitutionDepartments.mockResolvedValue({ ok: true })
  })

  it('rejects unauthenticated and non-admin callers on POST /api/institution/departments', async () => {
    const { POST } = await import('@/app/api/institution/departments/route')

    mockGetUser.mockResolvedValueOnce({ data: { user: null } })
    const unauth = await POST(
      new NextRequest('https://hottn.com/api/institution/departments', {
        method: 'POST',
        body: JSON.stringify({ departments: [] }),
      }),
    )
    expect(unauth.status).toBe(401)

    mockGetActiveMemberRole.mockResolvedValueOnce('student')
    const forbidden = await POST(
      new NextRequest('https://hottn.com/api/institution/departments', {
        method: 'POST',
        body: JSON.stringify({ departments: [] }),
      }),
    )
    expect(forbidden.status).toBe(403)
  })

  it('scopes department updates to active tenantId and ignores query tenant_id for non-super-admins', async () => {
    const { POST } = await import('@/app/api/institution/departments/route')

    const departments = [
      { id: 'dept_1', name: 'Computer Science', code: 'CSE', createdAt: '2026-12-14T00:00:00Z' },
    ]
    const res = await POST(
      new NextRequest('https://hottn.com/api/institution/departments?tenant_id=other-tenant', {
        method: 'POST',
        body: JSON.stringify({ departments }),
      }),
    )
    expect(res.status).toBe(200)
    expect(mockUpdateInstitutionDepartments).toHaveBeenCalledWith(
      'tenant-1',
      departments,
      { id: 'admin-1', email: 'admin@inst.edu' },
    )
  })
})
