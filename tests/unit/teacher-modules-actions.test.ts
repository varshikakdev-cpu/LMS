import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock server-only and next/cache
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

const mockTenantId = '00000000-0000-0000-0000-000000000001'
const mockTeacherId = 'teacher-123'

let mockCourseOwnershipFail = false
let mockRole: 'teacher' | 'student' | 'admin' = 'teacher'

// Mock state for course_modules and lessons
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

    const builder: any = {
      select: vi.fn(() => builder),
      insert: vi.fn((payload: any) => {
        if (currentTable === 'course_modules') {
          const row: ModuleRow = {
            id: `mod-${mockModules.length + 1}`,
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
                  const target = mockModules.find((m) => m[col1 as keyof ModuleRow] === val1 && m[col2 as keyof ModuleRow] === val2)
                  if (target) {
                    Object.assign(target, payload)
                  }
                  return Promise.resolve({ error: null })
                }
                if (currentTable === 'lessons') {
                  const target = mockLessons.find((l) => l[col1 as keyof LessonRow] === val1 && l[col2 as keyof LessonRow] === val2)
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
              const idx = mockModules.findIndex((m) => m[col1 as keyof ModuleRow] === val1 && m[col2 as keyof ModuleRow] === val2)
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
      in: vi.fn(() => {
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
          const filtered = mockModules.filter((m) => {
            for (const k in filters) {
              if ((m as any)[k] !== filters[k]) return false
            }
            return true
          })
          return resolve({ data: filtered, error: null })
        }
        if (currentTable === 'lessons') {
          const filtered = mockLessons.filter((l) => {
            for (const k in filters) {
              if ((l as any)[k] !== filters[k]) return false
            }
            return true
          })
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
  verifyCourseOwnership: vi.fn(async (_ctx: any, courseId: number) => {
    if (mockCourseOwnershipFail) {
      throw new Error('Unauthorized: You can only modify your own courses')
    }
    return { course_id: courseId, author_id: mockTeacherId }
  }),
}))

import {
  createModule,
  updateModule,
  deleteModule,
  assignLessonToModule,
  getCourseCurriculum,
} from '@/app/actions/teacher/modules'

describe('Teacher Modules Server Actions', () => {
  beforeEach(() => {
    mockCourseOwnershipFail = false
    mockRole = 'teacher'
    mockModules = []
    mockLessons = []
  })

  it('creates a new module with automatic sequence calculation', async () => {
    const res = await createModule(101, {
      title: 'Module 1: Getting Started',
      description: 'Introduction module',
    })

    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.data.module.title).toBe('Module 1: Getting Started')
      expect(res.data.module.sequence).toBe(1)
      expect(res.data.module.status).toBe('published')
    }
  })

  it('rejects module creation if title is empty', async () => {
    const res = await createModule(101, {
      title: '   ',
    })

    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toBe('Title is required')
    }
  })

  it('rejects module creation if caller lacks course ownership', async () => {
    mockCourseOwnershipFail = true
    const res = await createModule(101, {
      title: 'Unauthorized Module',
    })

    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toContain('You can only modify your own courses')
    }
  })

  it('updates an existing module', async () => {
    // Seed module
    mockModules.push({
      id: 'mod-1',
      course_id: 101,
      tenant_id: mockTenantId,
      title: 'Original Title',
      description: null,
      sequence: 1,
      status: 'draft',
      unlock_type: 'immediate',
      unlock_after_days: null,
      unlock_at: null,
    })

    const res = await updateModule(101, 'mod-1', {
      title: 'Updated Title',
      status: 'published',
    })

    expect(res.success).toBe(true)
    const updated = mockModules.find((m) => m.id === 'mod-1')
    expect(updated?.title).toBe('Updated Title')
    expect(updated?.status).toBe('published')
  })

  it('deletes a module and unlinks associated lessons without deleting lessons', async () => {
    mockModules.push({
      id: 'mod-1',
      course_id: 101,
      tenant_id: mockTenantId,
      title: 'To Be Deleted',
      description: null,
      sequence: 1,
      status: 'published',
      unlock_type: 'immediate',
      unlock_after_days: null,
      unlock_at: null,
    })

    mockLessons.push({
      id: 501,
      course_id: 101,
      tenant_id: mockTenantId,
      module_id: 'mod-1',
      title: 'Lesson in Module',
      sequence: 1,
      status: 'published',
      is_preview: false,
    })

    const res = await deleteModule(101, 'mod-1')
    expect(res.success).toBe(true)
    expect(mockModules).toHaveLength(0)

    // Lesson still exists, but module_id is null
    expect(mockLessons).toHaveLength(1)
    expect(mockLessons[0].id).toBe(501)
    expect(mockLessons[0].module_id).toBeNull()
  })

  it('assigns a lesson to a module within the same course', async () => {
    mockModules.push({
      id: 'mod-1',
      course_id: 101,
      tenant_id: mockTenantId,
      title: 'Target Module',
      description: null,
      sequence: 1,
      status: 'published',
      unlock_type: 'immediate',
      unlock_after_days: null,
      unlock_at: null,
    })

    mockLessons.push({
      id: 501,
      course_id: 101,
      tenant_id: mockTenantId,
      module_id: null,
      title: 'Unassigned Lesson',
      sequence: 1,
      status: 'published',
      is_preview: false,
    })

    const res = await assignLessonToModule(101, 501, 'mod-1')
    expect(res.success).toBe(true)
    expect(mockLessons[0].module_id).toBe('mod-1')
  })

  it('returns complete course curriculum hierarchy with modules and unassigned lessons', async () => {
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
      {
        id: 501,
        course_id: 101,
        tenant_id: mockTenantId,
        module_id: 'mod-1',
        title: 'Assigned Lesson',
        sequence: 1,
        status: 'published',
        is_preview: false,
      },
      {
        id: 502,
        course_id: 101,
        tenant_id: mockTenantId,
        module_id: null,
        title: 'Standalone Lesson',
        sequence: 2,
        status: 'published',
        is_preview: true,
      }
    )

    const res = await getCourseCurriculum(101)
    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.data.modules).toHaveLength(1)
      expect(res.data.modules[0].lessons).toHaveLength(1)
      expect(res.data.modules[0].lessons[0].id).toBe(501)
      expect(res.data.unassignedLessons).toHaveLength(1)
      expect(res.data.unassignedLessons[0].id).toBe(502)
    }
  })
})
