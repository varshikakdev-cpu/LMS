/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  deleteModule,
  reorderLessons,
  reorderCurriculum,
} from '@/app/actions/teacher/modules'

// Mock server-only and next/cache
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

const mockTenantId = '00000000-0000-0000-0000-000000000001'
const mockTeacherId = 'teacher-123'

let mockCourseOwnershipFail = false
let mockRole: 'teacher' | 'student' | 'admin' = 'teacher'

interface ModuleRow {
  id: string
  course_id: number
  tenant_id: string
  title: string
  description: string | null
  sequence: number
  status: string
  unlock_type: string
  unlock_after_days: number | null
  unlock_at: string | null
}

interface LessonRow {
  id: number
  course_id: number
  tenant_id: string
  module_id: string | null
  title: string
  sequence: number
  status: string
  is_preview: boolean
}

let mockModules: ModuleRow[] = []
let mockLessons: LessonRow[] = []

const mockSupabase = {
  from: (table: string) => {
    const currentTable = table
    const filters: Record<string, unknown> = {}
    let inFilter: { column: string; values: any[] } | null = null

    const builder: any = {
      select: vi.fn(() => builder),
      insert: vi.fn((payload: any) => {
        if (currentTable === 'course_modules') {
          const row: ModuleRow = {
            id: payload.id || `mod-${mockModules.length + 1}`,
            course_id: payload.course_id,
            tenant_id: payload.tenant_id,
            title: payload.title,
            description: payload.description || null,
            sequence: payload.sequence,
            status: payload.status,
            unlock_type: payload.unlock_type,
            unlock_after_days: payload.unlock_after_days ?? null,
            unlock_at: payload.unlock_at ?? null,
          }
          mockModules.push(row)
          return {
            select: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({ data: row, error: null }),
            })),
          }
        }
        return { select: vi.fn(() => ({ single: vi.fn().mockResolvedValue({ data: payload, error: null }) })) }
      }),
      update: vi.fn((payload: any) => {
        return {
          eq: vi.fn((col1: string, val1: any) => {
            return {
              eq: vi.fn((col2: string, val2: any) => {
                if (currentTable === 'course_modules') {
                  const target = mockModules.find(
                    (m) => m[col1 as keyof ModuleRow] === val1 && m[col2 as keyof ModuleRow] === val2
                  )
                  if (target) {
                    Object.assign(target, payload)
                  }
                  return Promise.resolve({ error: null })
                }
                if (currentTable === 'lessons') {
                  const target = mockLessons.find(
                    (l) => l[col1 as keyof LessonRow] === val1 && l[col2 as keyof LessonRow] === val2
                  )
                  if (target) {
                    Object.assign(target, payload)
                  }
                  return Promise.resolve({ error: null })
                }
                return Promise.resolve({ error: null })
              }),
            }
          }),
        }
      }),
      delete: vi.fn(() => ({
        eq: vi.fn((col1: string, val1: any) => ({
          eq: vi.fn((col2: string, val2: any) => {
            if (currentTable === 'course_modules') {
              const idx = mockModules.findIndex(
                (m) => m[col1 as keyof ModuleRow] === val1 && m[col2 as keyof ModuleRow] === val2
              )
              if (idx !== -1) {
                const deletedId = mockModules[idx].id
                mockModules.splice(idx, 1)
                // Set lessons module_id to null
                mockLessons.forEach((l) => {
                  if (l.module_id === deletedId) l.module_id = null
                })
              }
            }
            return Promise.resolve({ error: null })
          }),
        })),
      })),
      eq: vi.fn((col: string, val: any) => {
        filters[col] = val
        return builder
      }),
      in: vi.fn((column: string, values: any[]) => {
        inFilter = { column, values }
        return builder
      }),
      order: vi.fn(() => builder),
      limit: vi.fn(() => {
        if (currentTable === 'course_modules') {
          const sorted = [...mockModules]
            .filter((m) => (!filters.course_id || m.course_id === filters.course_id) && (!filters.tenant_id || m.tenant_id === filters.tenant_id))
            .sort((a, b) => b.sequence - a.sequence)
          return Promise.resolve({ data: sorted.slice(0, 1), error: null })
        }
        return Promise.resolve({ data: [], error: null })
      }),
      single: vi.fn(() => {
        if (currentTable === 'course_modules') {
          const mod = mockModules.find((m) => {
            for (const k in filters) {
              if ((m as any)[k] !== filters[k]) return false
            }
            return true
          })
          return Promise.resolve({ data: mod || null, error: mod ? null : { message: 'Not found' } })
        }
        if (currentTable === 'lessons') {
          const lesson = mockLessons.find((l) => {
            for (const k in filters) {
              if ((l as any)[k] !== filters[k]) return false
            }
            return true
          })
          return Promise.resolve({ data: lesson || null, error: lesson ? null : { message: 'Not found' } })
        }
        return Promise.resolve({ data: null, error: null })
      }),
      then: (resolve: (val: any) => void) => {
        if (currentTable === 'course_modules') {
          let filtered = mockModules.filter((m) => {
            for (const k in filters) {
              if ((m as any)[k] !== filters[k]) return false
            }
            return true
          })
          if (inFilter) {
            filtered = filtered.filter((m) => inFilter!.values.includes((m as any)[inFilter!.column]))
          }
          return resolve({ data: filtered, error: null })
        }
        if (currentTable === 'lessons') {
          let filtered = mockLessons.filter((l) => {
            for (const k in filters) {
              if ((l as any)[k] !== filters[k]) return false
            }
            return true
          })
          if (inFilter) {
            filtered = filtered.filter((l) => inFilter!.values.includes((l as any)[inFilter!.column]))
          }
          return resolve({ data: filtered, error: null })
        }
        return resolve({ data: [], error: null })
      },
    }

    return builder
  },
}

vi.mock('@/lib/actions/utils', () => ({
  actionHandler: async (fn: () => Promise<any>) => {
    try {
      const data = await fn()
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  },
  requireTeacherOrAdmin: vi.fn(async () => {
    if (mockRole !== 'teacher' && mockRole !== 'admin') {
      throw new Error('Unauthorized: Teacher or admin access required')
    }
    return {
      userId: mockTeacherId,
      tenantId: mockTenantId,
      role: mockRole,
      supabase: mockSupabase,
    }
  }),
  verifyCourseOwnership: vi.fn(async () => {
    if (mockCourseOwnershipFail) {
      throw new Error('Unauthorized: You can only modify your own courses')
    }
    return { course_id: 101, author_id: mockTeacherId }
  }),
}))

describe('Curriculum Builder Server Actions & Reordering (Slice 2.3)', () => {
  beforeEach(() => {
    mockModules = []
    mockLessons = []
    mockCourseOwnershipFail = false
    mockRole = 'teacher'
    vi.clearAllMocks()
  })

  it('reorders lessons within a module, updating sequences to 1-indexed', async () => {
    mockModules.push({
      id: 'mod-1',
      course_id: 101,
      tenant_id: mockTenantId,
      title: 'Module 1',
      description: null,
      sequence: 1,
      status: 'published',
      unlock_type: 'immediate',
      unlock_after_days: null,
      unlock_at: null,
    })

    mockLessons.push(
      { id: 1, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-1', title: 'Lesson 1', sequence: 1, status: 'published', is_preview: false },
      { id: 2, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-1', title: 'Lesson 2', sequence: 2, status: 'published', is_preview: false },
      { id: 3, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-1', title: 'Lesson 3', sequence: 3, status: 'published', is_preview: false }
    )

    // Reorder: 3, 1, 2
    const res = await reorderLessons(101, 'mod-1', [3, 1, 2])
    expect(res.success).toBe(true)

    const l1 = mockLessons.find((l) => l.id === 1)!
    const l2 = mockLessons.find((l) => l.id === 2)!
    const l3 = mockLessons.find((l) => l.id === 3)!

    expect(l3.sequence).toBe(1)
    expect(l1.sequence).toBe(2)
    expect(l2.sequence).toBe(3)
  })

  it('moves a lesson to another module during reorderLessons', async () => {
    mockModules.push(
      { id: 'mod-1', course_id: 101, tenant_id: mockTenantId, title: 'Mod 1', description: null, sequence: 1, status: 'published', unlock_type: 'immediate', unlock_after_days: null, unlock_at: null },
      { id: 'mod-2', course_id: 101, tenant_id: mockTenantId, title: 'Mod 2', description: null, sequence: 2, status: 'published', unlock_type: 'immediate', unlock_after_days: null, unlock_at: null }
    )

    mockLessons.push(
      { id: 10, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-1', title: 'Lesson 10', sequence: 1, status: 'published', is_preview: false }
    )

    // Move lesson 10 to mod-2
    const res = await reorderLessons(101, 'mod-2', [10])
    expect(res.success).toBe(true)

    const l10 = mockLessons.find((l) => l.id === 10)!
    expect(l10.module_id).toBe('mod-2')
    expect(l10.sequence).toBe(1)
  })

  it('rejects reorderLessons if target module does not exist in this course', async () => {
    mockLessons.push(
      { id: 10, course_id: 101, tenant_id: mockTenantId, module_id: null, title: 'Lesson 10', sequence: 1, status: 'published', is_preview: false }
    )

    const res = await reorderLessons(101, 'non-existent-mod', [10])
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/Target module not found/)
    }
  })

  it('rejects reorderLessons if lesson does not belong to the course', async () => {
    mockModules.push(
      { id: 'mod-1', course_id: 101, tenant_id: mockTenantId, title: 'Mod 1', description: null, sequence: 1, status: 'published', unlock_type: 'immediate', unlock_after_days: null, unlock_at: null }
    )

    // Lesson belongs to course 999, not 101
    mockLessons.push(
      { id: 99, course_id: 999, tenant_id: mockTenantId, module_id: null, title: 'Foreign Lesson', sequence: 1, status: 'published', is_preview: false }
    )

    const res = await reorderLessons(101, 'mod-1', [99])
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/One or more lessons do not exist or do not belong to this course/)
    }
  })

  it('atomically reorders modules and lessons in reorderCurriculum', async () => {
    mockModules.push(
      { id: 'mod-1', course_id: 101, tenant_id: mockTenantId, title: 'Mod 1', description: null, sequence: 1, status: 'published', unlock_type: 'immediate', unlock_after_days: null, unlock_at: null },
      { id: 'mod-2', course_id: 101, tenant_id: mockTenantId, title: 'Mod 2', description: null, sequence: 2, status: 'published', unlock_type: 'immediate', unlock_after_days: null, unlock_at: null }
    )
    mockLessons.push(
      { id: 1, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-1', title: 'L1', sequence: 1, status: 'published', is_preview: false },
      { id: 2, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-1', title: 'L2', sequence: 2, status: 'published', is_preview: false }
    )

    const res = await reorderCurriculum(101, {
      modules: [
        { id: 'mod-2', sequence: 1 },
        { id: 'mod-1', sequence: 2 },
      ],
      lessons: [
        { id: 2, moduleId: 'mod-2', sequence: 1 },
        { id: 1, moduleId: 'mod-1', sequence: 1 },
      ],
    })

    expect(res.success).toBe(true)

    const m1 = mockModules.find((m) => m.id === 'mod-1')!
    const m2 = mockModules.find((m) => m.id === 'mod-2')!
    expect(m2.sequence).toBe(1)
    expect(m1.sequence).toBe(2)

    const l2 = mockLessons.find((l) => l.id === 2)!
    expect(l2.module_id).toBe('mod-2')
    expect(l2.sequence).toBe(1)
  })

  it('rejects reorderCurriculum if duplicate module sequences are provided', async () => {
    mockModules.push(
      { id: 'mod-1', course_id: 101, tenant_id: mockTenantId, title: 'Mod 1', description: null, sequence: 1, status: 'published', unlock_type: 'immediate', unlock_after_days: null, unlock_at: null },
      { id: 'mod-2', course_id: 101, tenant_id: mockTenantId, title: 'Mod 2', description: null, sequence: 2, status: 'published', unlock_type: 'immediate', unlock_after_days: null, unlock_at: null }
    )

    const res = await reorderCurriculum(101, {
      modules: [
        { id: 'mod-1', sequence: 1 },
        { id: 'mod-2', sequence: 1 }, // duplicate sequence!
      ],
    })

    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/Duplicate module sequences/)
    }
  })

  it('rejects reorderCurriculum if caller is not the course owner or admin', async () => {
    mockCourseOwnershipFail = true

    const res = await reorderCurriculum(101, {
      modules: [{ id: 'mod-1', sequence: 1 }],
    })

    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/Unauthorized: You can only modify your own courses/)
    }
  })

  it('rejects reorderCurriculum with student role', async () => {
    mockRole = 'student'

    const res = await reorderCurriculum(101, {
      modules: [{ id: 'mod-1', sequence: 1 }],
    })

    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/Teacher or admin access required/)
    }
  })

  it('verifies safe module deletion preserves lessons without data loss', async () => {
    mockModules.push({
      id: 'mod-target',
      course_id: 101,
      tenant_id: mockTenantId,
      title: 'Module To Delete',
      description: null,
      sequence: 1,
      status: 'published',
      unlock_type: 'immediate',
      unlock_after_days: null,
      unlock_at: null,
    })

    mockLessons.push(
      { id: 201, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-target', title: 'Critical Lesson 1', sequence: 1, status: 'published', is_preview: false },
      { id: 202, course_id: 101, tenant_id: mockTenantId, module_id: 'mod-target', title: 'Critical Lesson 2', sequence: 2, status: 'published', is_preview: false }
    )

    const res = await deleteModule(101, 'mod-target')
    expect(res.success).toBe(true)

    // Module was removed
    expect(mockModules.find((m) => m.id === 'mod-target')).toBeUndefined()

    // Lessons still exist, now unassigned (module_id = null)
    const l1 = mockLessons.find((l) => l.id === 201)!
    const l2 = mockLessons.find((l) => l.id === 202)!
    expect(l1.module_id).toBeNull()
    expect(l2.module_id).toBeNull()
    expect(l1.title).toBe('Critical Lesson 1')
    expect(l2.title).toBe('Critical Lesson 2')
  })
})
