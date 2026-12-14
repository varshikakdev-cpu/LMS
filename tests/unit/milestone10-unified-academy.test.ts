import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetCurrentUserId = vi.fn()
const mockGetCurrentTenantId = vi.fn()
const mockGetActiveMemberRole = vi.fn()
const mockGetCurrentTenant = vi.fn()
const mockGetTenantAiEnabled = vi.fn()
const mockCheckCourseLimit = vi.fn()
const mockAdminFrom = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentUserId: mockGetCurrentUserId,
  getCurrentTenantId: mockGetCurrentTenantId,
  getCurrentTenant: mockGetCurrentTenant,
}))
vi.mock('@/lib/supabase/get-user-role', () => ({
  getActiveMemberRole: mockGetActiveMemberRole,
}))
vi.mock('@/lib/ai/ui-flags', () => ({
  getTenantAiEnabled: mockGetTenantAiEnabled,
}))
vi.mock('@/app/actions/teacher/courses', () => ({
  checkCourseLimit: mockCheckCourseLimit,
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: mockAdminFrom }),
}))

describe('Milestone 10 — Unified AI Academy & Regressions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUserId.mockResolvedValue('admin-1')
    mockGetCurrentTenantId.mockResolvedValue('tenant-1')
    mockGetActiveMemberRole.mockResolvedValue('admin')
    mockGetCurrentTenant.mockResolvedValue({ id: 'tenant-1', name: 'HOTTN Academy', slug: 'hottn' })
    mockGetTenantAiEnabled.mockResolvedValue(true)
    mockCheckCourseLimit.mockResolvedValue({ canCreate: true })
  })

  it('REG-M10-01: persists durable idempotency in tenant_settings and rejects mismatched payload reuse', async () => {
    const store = new Map<string, unknown>()
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'tenant_settings') {
        return {
          select: () => ({
            eq: () => ({
              eq: (_col: string, key: string) => ({
                maybeSingle: async () => ({ data: store.has(key) ? { setting_value: store.get(key) } : null }),
              }),
            }),
          }),
          upsert: async (row: { setting_key: string; setting_value: unknown }) => {
            store.set(row.setting_key, row.setting_value)
            return { error: null }
          },
        }
      }
      if (table === 'profiles') return { upsert: vi.fn().mockResolvedValue({ error: null }) }
      if (table === 'courses') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    gte: () => ({
                      order: () => ({
                        limit: () => ({ maybeSingle: async () => ({ data: null }) }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          insert: () => ({ select: () => ({ single: async () => ({ data: { course_id: 701 }, error: null }) }) }),
        }
      }
      if (table === 'lessons') return { insert: vi.fn().mockResolvedValue({ error: null }) }
      if (table === 'products') {
        return { insert: () => ({ select: () => ({ single: async () => ({ data: { product_id: 801 }, error: null }) }) }) }
      }
      if (table === 'product_courses') return { insert: vi.fn().mockResolvedValue({ error: null }) }
      return {}
    })

    const { executeApprovedAcademyBlueprint } = await import('@/app/actions/admin/academy-manager')
    const blueprintA = {
      courseTitle: 'Python Bootcamp',
      courseDescription: 'Comprehensive hands-on Python academy for beginners.',
      productName: 'Python Bootcamp Pass',
      priceInr: 2999,
      lessons: [
        { title: 'Lesson 1', contentStub: 'Introduction to Python variables and types with examples.' },
        { title: 'Lesson 2', contentStub: 'Control flow with loops and conditionals in Python.' },
      ],
      promoCopy: 'Join our 30-day Python academy and build real projects!',
    }

    const first = await executeApprovedAcademyBlueprint(blueprintA, 'm10-idem-1')
    expect(first).toEqual({ ok: true, courseId: 701, productId: 801, lessonCount: 2 })
    expect(store.size).toBe(1)

    const replay = await executeApprovedAcademyBlueprint(blueprintA, 'm10-idem-1')
    expect(replay).toEqual(first)

    const mismatched = await executeApprovedAcademyBlueprint(
      { ...blueprintA, courseTitle: 'Different Title' },
      'm10-idem-1',
    )
    expect(mismatched.ok).toBe(false)
    expect(mismatched.error).toContain('different blueprint payload')
  })

  it('REG-M10-03: rejects fake PDFs without %PDF- magic bytes and flags truncated text', async () => {
    const { extractSourceDocumentText, MAX_EXTRACTED_CHARS } = await import(
      '@/lib/ai/document-extractor'
    )

    const fakePdf = await extractSourceDocumentText({
      name: 'fake.pdf',
      type: 'application/pdf',
      size: 64,
      arrayBuffer: async () => Buffer.from('<html>not a pdf</html>'),
    })
    expect(fakePdf.ok).toBe(false)
    expect(fakePdf.errorCode).toBe('UNSUPPORTED_TYPE')

    const longText = 'A'.repeat(MAX_EXTRACTED_CHARS + 500)
    const truncatedRes = await extractSourceDocumentText({
      name: 'syllabus.txt',
      type: 'text/plain',
      size: longText.length,
      arrayBuffer: async () => Buffer.from(longText),
    })
    expect(truncatedRes.ok).toBe(true)
    expect(truncatedRes.truncated).toBe(true)
    expect(truncatedRes.charCount).toBeLessThanOrEqual(MAX_EXTRACTED_CHARS)
  })

  it('enforces admin-only access and tenant isolation on academy workspace actions', async () => {
    mockGetActiveMemberRole.mockResolvedValue('student')
    const { getAcademyWorkspaceState, saveAcademyWorkspaceRef } = await import(
      '@/app/actions/admin/academy-workspace'
    )
    await expect(getAcademyWorkspaceState()).rejects.toThrow(/Unauthorized/)

    mockGetActiveMemberRole.mockResolvedValue('admin')
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'courses') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null }) }),
            }),
          }),
        }
      }
      return {}
    })

    const crossTenantRes = await saveAcademyWorkspaceRef({
      objective: 'Launch Tamil Python Academy',
      courseId: 9999,
    })
    expect(crossTenantRes.ok).toBe(false)
    expect(crossTenantRes.error).toContain('not found in this organization')
  })

  it('exposes deployment identity via GET /api/health', async () => {
    const { GET } = await import('@/app/api/health/route')
    const res = await GET()
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; service: string }
    expect(body.ok).toBe(true)
    expect(body.service).toBe('hottn-lms')
  })
})
