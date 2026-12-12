import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockAdminFrom = vi.fn()
const mockGetCurrentUserId = vi.fn()
const mockGetActiveMemberRole = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
}))

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentTenantId: async () => 'tenant-crm-1',
  getCurrentUserId: mockGetCurrentUserId,
}))

vi.mock('@/lib/supabase/get-user-role', () => ({
  getActiveMemberRole: mockGetActiveMemberRole,
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

describe('Milestone 3 & 6B Education CRM & Attendance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects invalid enquiry payload on POST /api/leads', async () => {
    const { POST } = await import('@/app/api/leads/route')
    const req = new Request('http://localhost/api/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fullName: 'A', email: 'not-an-email' }),
    })
    const res = await POST(req as never)
    expect(res.status).toBe(400)
  })

  it('inserts a valid new student enquiry on POST /api/leads', async () => {
    const insertSpy = vi.fn().mockResolvedValue({ error: null })
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'education_leads') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          insert: insertSpy,
        }
      }
      return {}
    })

    const { POST } = await import('@/app/api/leads/route')
    const req = new Request('http://localhost/api/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Ananya Sharma',
        email: 'ananya@example.com',
        phone: '+91 9876543210',
        notes: 'Interested in Python batch',
      }),
    })
    const res = await POST(req as never)
    expect(res.status).toBe(201)
    expect(insertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: 'tenant-crm-1',
        full_name: 'Ananya Sharma',
        email: 'ananya@example.com',
        stage: 'new_enquiry',
      }),
    )
  })

  it('deduplicates repeated enquiries for the same email and tenant', async () => {
    const updateEqTenant = vi.fn().mockResolvedValue({ error: null })
    const updateSpy = vi.fn(() => ({ eq: () => ({ eq: updateEqTenant }) }))
    const insertSpy = vi.fn()

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'education_leads') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({
                        data: { id: 'lead-1', phone: null, course_id: null, notes: 'Initial' },
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          update: updateSpy,
          insert: insertSpy,
        }
      }
      return {}
    })

    const { POST } = await import('@/app/api/leads/route')
    const req = new Request('http://localhost/api/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Ananya Sharma',
        email: 'ananya@example.com',
        notes: 'Weekend batch?',
      }),
    })
    const res = await POST(req as never)
    expect(res.status).toBe(200)
    const json = (await res.json()) as { ok?: boolean; duplicate?: boolean }
    expect(json).toEqual({ ok: true, duplicate: true })
    expect(insertSpy).not.toHaveBeenCalled()
    expect(updateSpy).toHaveBeenCalled()
  })

  it('blocks students from mutating CRM leads', async () => {
    mockGetCurrentUserId.mockResolvedValue('student-1')
    mockGetActiveMemberRole.mockResolvedValue('student')

    const { createTenantLead, assignLeadStaff } = await import('@/app/actions/admin/crm')
    await expect(
      createTenantLead({ fullName: 'Test Lead', email: 'lead@example.com' }),
    ).rejects.toThrow(/Forbidden/)
    await expect(assignLeadStaff('lead-1', 'staff-1')).rejects.toThrow(/Forbidden/)
  })
})
