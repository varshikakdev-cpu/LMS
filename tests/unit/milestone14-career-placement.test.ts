import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetCurrentUserId = vi.fn()
const mockGetCurrentTenantId = vi.fn()
const mockVerifyAdminAccess = vi.fn()
const mockAdminFrom = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentUserId: mockGetCurrentUserId,
  getCurrentTenantId: mockGetCurrentTenantId,
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: mockAdminFrom }),
  verifyAdminAccess: mockVerifyAdminAccess,
}))

describe('Milestone 14 — Career Development & Placement', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUserId.mockResolvedValue('student-1')
    mockGetCurrentTenantId.mockResolvedValue('tenant-1')
    mockVerifyAdminAccess.mockResolvedValue({ userId: 'admin-1', tenantId: 'tenant-1' })
  })

  it('rejects unauthenticated callers and invalid URLs on student career profile', async () => {
    mockGetCurrentUserId.mockResolvedValue(null)
    const { saveStudentCareerProfileAction } = await import('@/app/actions/student/career')
    expect(
      await saveStudentCareerProfileAction({
        headline: 'Dev',
        targetRole: 'Backend Engineer',
        skills: ['Python'],
        portfolioUrl: '',
        linkedinUrl: '',
        githubUrl: '',
        placementOptIn: false,
      }),
    ).toEqual({ ok: false, error: 'Unauthorized' })

    mockGetCurrentUserId.mockResolvedValue('student-1')
    const badUrl = await saveStudentCareerProfileAction({
      headline: 'Dev',
      targetRole: 'Backend Engineer',
      skills: ['Python'],
      portfolioUrl: 'javascript:alert(1)',
      linkedinUrl: '',
      githubUrl: '',
      placementOptIn: false,
    })
    expect(badUrl.ok).toBe(false)
  })

  it('prevents cross-tenant opportunity application tracking', async () => {
    mockAdminFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null }) }),
        }),
      }),
    })

    const { updateOpportunityApplicationAction } = await import('@/app/actions/student/career')
    const res = await updateOpportunityApplicationAction({
      opportunityId: 'other-tenant-opp',
      stage: 'applied',
    })
    expect(res).toEqual({ ok: false, error: 'Opportunity not found in this organization.' })
  })

  it('surfaces only placementOptIn=true students to admins and creates tenant-scoped opportunities', async () => {
    const store = new Map<string, unknown>([
      [
        'career_profile_student-private',
        { targetRole: 'Private Student', skills: ['SQL'], placementOptIn: false },
      ],
      [
        'career_profile_student-optin',
        {
          targetRole: 'Python Developer',
          skills: ['Python', 'Django'],
          portfolioUrl: 'https://example.com/p',
          placementOptIn: true,
        },
      ],
    ])

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'tenant_settings') {
        return {
          select: () => ({
            eq: () => ({
              like: (_c: string, prefix: string) => {
                const p = prefix.replace('%', '')
                const rows = Array.from(store.entries())
                  .filter(([k]) => k.startsWith(p))
                  .map(([setting_key, setting_value]) => ({ setting_key, setting_value }))
                return {
                  order: () => ({ limit: async () => ({ data: rows }) }),
                  limit: async () => ({ data: rows }),
                }
              },
            }),
          }),
          upsert: async (row: { setting_key: string; setting_value: unknown }) => {
            store.set(row.setting_key, row.setting_value)
            return { error: null }
          },
        }
      }
      return {}
    })

    const { createPlacementOpportunityAction, getAdminPlacementsDesk } = await import(
      '@/app/actions/admin/placements'
    )

    const created = await createPlacementOpportunityAction({
      title: 'Junior Python Intern',
      company: 'HOTTN Labs',
      location: 'Remote',
      roleType: 'internship',
      targetSkills: ['Python', 'SQL'],
      applyUrl: 'https://hottn.com/apply',
    })
    expect(created.ok).toBe(true)
    expect(created.opportunity?.status).toBe('open')

    const desk = await getAdminPlacementsDesk()
    expect(desk.opportunities).toHaveLength(1)
    expect(desk.optedInStudents.map((s) => s.userId)).toEqual(['student-optin'])
  })

  it('blocks non-admins from admin placement actions', async () => {
    mockVerifyAdminAccess.mockRejectedValue(new Error('Unauthorized'))
    const { createPlacementOpportunityAction } = await import('@/app/actions/admin/placements')
    const res = await createPlacementOpportunityAction({
      title: 'Intern',
      company: 'Acme',
      location: 'Remote',
      roleType: 'internship',
      targetSkills: ['JS'],
      applyUrl: '',
    })
    expect(res).toEqual({ ok: false, error: 'Unauthorized' })
  })
})
