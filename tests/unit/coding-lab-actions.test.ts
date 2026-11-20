import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createCodingLab,
  updateCodingLab,
  setCodingLabStatus,
  getTeacherCodingLab,
} from '@/app/actions/teacher/coding-labs'

// Mocks
const mockUserId = 'teacher-user-123'
const mockTenantId = 'tenant-xyz'

const mockRequireTeacherOrAdmin = vi.fn()
const mockVerifyCourseOwnership = vi.fn()
const mockTrack = vi.fn()

vi.mock('@/lib/actions/utils', () => ({
  actionHandler: async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn()
      return { success: true, data }
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message }
    }
  },
  requireTeacherOrAdmin: () => mockRequireTeacherOrAdmin(),
  verifyCourseOwnership: (ctx: unknown, courseId: number) =>
    mockVerifyCourseOwnership(ctx, courseId),
}))

vi.mock('@/lib/analytics/server', () => ({
  track: (...args: unknown[]) => mockTrack(...args),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

interface MockChain {
  insert: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  select: ReturnType<typeof vi.fn>
  delete: ReturnType<typeof vi.fn>
  eq: ReturnType<typeof vi.fn>
  maybeSingle: ReturnType<typeof vi.fn>
  single: ReturnType<typeof vi.fn>
}

function createMockSupabase(overrides: Record<string, unknown> = {}) {
  const insertMock = vi.fn()
  const updateMock = vi.fn()
  const selectMock = vi.fn()
  const deleteMock = vi.fn()

  const chain: MockChain = {
    insert: insertMock,
    update: updateMock,
    select: selectMock,
    delete: deleteMock,
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    single: vi.fn().mockResolvedValue({ data: null, error: null }),
  }

  insertMock.mockReturnValue(chain)
  updateMock.mockReturnValue(chain)
  selectMock.mockReturnValue(chain)
  deleteMock.mockReturnValue(chain)

  const fromMock = vi.fn().mockReturnValue(chain)

  return {
    from: fromMock,
    insertMock,
    updateMock,
    selectMock,
    deleteMock,
    chain,
    ...overrides,
  }
}

describe('Teacher Coding Labs Actions', () => {
  let mockSupabase: ReturnType<typeof createMockSupabase>

  beforeEach(() => {
    vi.clearAllMocks()
    mockSupabase = createMockSupabase()
    mockRequireTeacherOrAdmin.mockResolvedValue({
      userId: mockUserId,
      tenantId: mockTenantId,
      role: 'teacher',
      supabase: mockSupabase,
    })
    mockVerifyCourseOwnership.mockResolvedValue(undefined)
  })

  describe('createCodingLab', () => {
    it('creates a coding lab with default runtime and starter files', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: { id: 101 },
        error: null,
      })

      const res = await createCodingLab(1, {
        title: 'Learn React Hooks',
        instructions: 'Implement useState counter',
        runtime_template: 'react',
        passing_score: 80,
      })

      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.exerciseId).toBe(101)
      }
      expect(mockSupabase.from).toHaveBeenCalledWith('exercises')
      expect(mockSupabase.insertMock).toHaveBeenCalled()
      const insertArg = mockSupabase.insertMock.mock.calls[0][0]
      expect(insertArg.title).toBe('Learn React Hooks')
      expect(insertArg.runtime_template).toBe('react')
      expect(insertArg.passing_score).toBe(80)
      expect(insertArg.starter_files['/App.js']).toBeDefined()
    })

    it('rejects creation when title is empty', async () => {
      const res = await createCodingLab(1, {
        title: '   ',
        instructions: 'Do something',
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toBe('Title is required')
      }
    })

    it('validates module belongs to course when module_id is passed', async () => {
      // module lookup returns null
      mockSupabase.chain.maybeSingle.mockResolvedValueOnce({
        data: null,
        error: null,
      })

      const res = await createCodingLab(1, {
        title: 'Module Test Lab',
        instructions: 'Code in module',
        module_id: 'mod-not-in-course',
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('module does not belong to this course')
      }
    })
  })

  describe('updateCodingLab', () => {
    it('updates lab files and attributes for authorized course owner', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: {
          id: 101,
          runtime_template: 'react',
          starter_files: {},
          exercise_config: {},
        },
        error: null,
      })
      mockSupabase.chain.update.mockReturnValue(mockSupabase.chain)

      const res = await updateCodingLab(1, 101, {
        title: 'Updated Counter Lab',
        passing_score: 90,
        starter_files: {
          '/App.js': '// custom starter',
        },
      })

      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.exerciseId).toBe(101)
      }
      expect(mockSupabase.updateMock).toHaveBeenCalled()
    })

    it('rejects update if exercise does not exist or tenant does not own it', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: null,
        error: new Error('Not found'),
      })

      const res = await updateCodingLab(1, 999, {
        title: 'Cross Tenant Attempt',
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toBe('Exercise not found')
      }
    })
  })

  describe('setCodingLabStatus', () => {
    it('updates status to published', async () => {
      const res = await setCodingLabStatus(1, 101, 'published')
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.status).toBe('published')
      }
      expect(mockSupabase.updateMock).toHaveBeenCalledWith({ status: 'published' })
    })

    it('updates status to archived', async () => {
      const res = await setCodingLabStatus(1, 101, 'archived')
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.status).toBe('archived')
      }
      expect(mockSupabase.updateMock).toHaveBeenCalledWith({ status: 'archived' })
    })

    it('rejects status update if course ownership check fails', async () => {
      mockVerifyCourseOwnership.mockRejectedValueOnce(new Error('Forbidden: Not your course'))

      const res = await setCodingLabStatus(99, 101, 'published')
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Forbidden: Not your course')
      }
    })
  })

  describe('Authorization and Access Control', () => {
    it('rejects unauthenticated or non-teacher user from creating coding lab', async () => {
      mockRequireTeacherOrAdmin.mockRejectedValueOnce(new Error('Unauthorized: Staff role required'))

      const res = await createCodingLab(1, {
        title: 'Hacker Lab',
        instructions: 'Should fail',
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Staff role required')
      }
    })
  })

  describe('getTeacherCodingLab', () => {
    it('returns exercise details with secrets merged for teacher', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: {
          id: 101,
          title: 'Secure Lab',
          exercise_config: { passing_score: 75 },
          exercise_grading_secrets: {
            config: { evaluation_criteria: 'Must use custom hook' },
          },
        },
        error: null,
      })

      const res = await getTeacherCodingLab(1, 101)
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.exercise.title).toBe('Secure Lab')
        expect(
          (res.data.exercise.exercise_config as Record<string, unknown>).evaluation_criteria
        ).toBe('Must use custom hook')
      }
    })
  })
})
