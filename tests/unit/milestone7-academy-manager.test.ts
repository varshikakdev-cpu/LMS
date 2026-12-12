import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockAdminFrom = vi.fn()
const mockGetCurrentUserId = vi.fn()
const mockGetActiveMemberRole = vi.fn()
const mockCheckCourseLimit = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
}))

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentTenantId: async () => 'tenant-ai-1',
  getCurrentUserId: mockGetCurrentUserId,
  getCurrentTenant: async () => ({ id: 'tenant-ai-1', name: 'Test Academy' }),
}))

vi.mock('@/lib/supabase/get-user-role', () => ({
  getActiveMemberRole: mockGetActiveMemberRole,
}))

vi.mock('@/app/actions/teacher/courses', () => ({
  checkCourseLimit: mockCheckCourseLimit,
}))

vi.mock('@/lib/ai/tenant-ai', () => ({
  createTenantAi: () => ({
    getModelForFeature: async () => {
      throw new Error('No BYOK key configured')
    },
  }),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

describe('Milestone 7 Approval-Driven AI Academy Manager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('blocks non-admin users from proposing or executing academy blueprints', async () => {
    mockGetCurrentUserId.mockResolvedValue('teacher-1')
    mockGetActiveMemberRole.mockResolvedValue('teacher')

    const { proposeAcademyBlueprint, executeApprovedAcademyBlueprint } = await import(
      '@/app/actions/admin/academy-manager'
    )

    await expect(
      proposeAcademyBlueprint({ topic: 'Python', audience: 'Students', durationDays: 30, priceInr: 2999 }),
    ).rejects.toThrow(/Forbidden/)

    await expect(
      executeApprovedAcademyBlueprint({
        courseTitle: 'Python Course',
        courseDescription: 'A complete Python programming course for beginners.',
        productName: 'Python Cohort',
        priceInr: 2999,
        lessons: [
          { title: 'Lesson 1', contentStub: 'Content stub for lesson 1 with details.' },
          { title: 'Lesson 2', contentStub: 'Content stub for lesson 2 with details.' },
        ],
        promoCopy: 'Join our Python cohort today!',
      }),
    ).rejects.toThrow(/Forbidden/)
  })

  it('returns deterministic template fallback marked aiPowered: false when BYOK is unconfigured', async () => {
    mockGetCurrentUserId.mockResolvedValue('admin-1')
    mockGetActiveMemberRole.mockResolvedValue('admin')

    const { proposeAcademyBlueprint } = await import('@/app/actions/admin/academy-manager')
    const res = await proposeAcademyBlueprint({
      topic: 'Python Programming',
      audience: 'College students',
      durationDays: 30,
      priceInr: 2999,
    })

    expect(res.ok).toBe(true)
    expect(res.aiPowered).toBe(false)
    expect(res.blueprint?.priceInr).toBe(2999)
    expect(res.blueprint?.lessons.length).toBeGreaterThanOrEqual(2)
  })

  it('creates draft course, draft lessons, and inactive product only after approval', async () => {
    mockGetCurrentUserId.mockResolvedValue('admin-1')
    mockGetActiveMemberRole.mockResolvedValue('admin')
    mockCheckCourseLimit.mockResolvedValue({ canCreate: true })

    const courseInsert = vi.fn(() => ({
      select: () => ({ single: async () => ({ data: { course_id: 101 }, error: null }) }),
    }))
    const lessonInsert = vi.fn().mockResolvedValue({ error: null })
    const productInsert = vi.fn(() => ({
      select: () => ({ single: async () => ({ data: { product_id: 202 }, error: null }) }),
    }))
    const productCourseInsert = vi.fn().mockResolvedValue({ error: null })

    const courseSelect = () => ({
      eq: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              gte: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: null }),
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    })

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'profiles') return { upsert: vi.fn().mockResolvedValue({ error: null }) }
      if (table === 'courses') return { select: courseSelect, insert: courseInsert }
      if (table === 'lessons') return { insert: lessonInsert }
      if (table === 'products') return { insert: productInsert }
      if (table === 'product_courses') return { insert: productCourseInsert }
      return {}
    })

    const { executeApprovedAcademyBlueprint } = await import('@/app/actions/admin/academy-manager')
    const res = await executeApprovedAcademyBlueprint({
      courseTitle: '30-Day Python Academy',
      courseDescription: 'Structured 30-day Python course for college students.',
      productName: 'Python Cohort',
      priceInr: 2999,
      lessons: [
        { title: 'Module 1: Basics', contentStub: '## Basics\nVariables and types.' },
        { title: 'Module 2: Functions', contentStub: '## Functions\nLoops and functions.' },
      ],
      promoCopy: 'Join our 30-day Python Academy!',
    })

    expect(res).toEqual({ ok: true, courseId: 101, productId: 202, lessonCount: 2 })
    expect(courseInsert).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft' }))
    expect(productInsert).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'inactive', currency: 'INR', price: 2999 }),
    )
  })
})
