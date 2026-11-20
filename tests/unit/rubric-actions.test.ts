import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createRubric,
  updateRubric,
  getTeacherRubric,
  getStudentRubric,
} from '@/app/actions/teacher/rubrics'
import {
  submitInstructorReview,
  getPendingReviewSubmissions,
} from '@/app/actions/teacher/grading-review'
import type { RubricCriterion } from '@/lib/rubrics/rubric-engine'

// Mocks
const mockUserId = 'teacher-101'
const mockTenantId = 'tenant-xyz'

const mockRequireTeacherOrAdmin = vi.fn()
const mockVerifyCourseOwnership = vi.fn()
const mockRecordExerciseCompletion = vi.fn()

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

vi.mock('@/lib/exercises/record-completion', () => ({
  recordExerciseCompletion: (...args: unknown[]) =>
    mockRecordExerciseCompletion(...args),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

type MockChain = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

function createMockSupabase() {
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
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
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
  }
}

// Mock admin client
const mockAdminSupabase = createMockSupabase()
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => mockAdminSupabase,
}))

describe('Teacher Rubric & Review Actions', () => {
  let mockSupabase: ReturnType<typeof createMockSupabase>

  const sampleCriteria: RubricCriterion[] = [
    {
      id: 'crit-arch',
      title: 'Architecture',
      description: 'System design',
      max_points: 50,
      weight: 1,
      exemplary_guidance: 'Exemplary separation of concerns',
    },
    {
      id: 'crit-tests',
      title: 'Test Quality',
      description: 'Test coverage',
      max_points: 50,
      weight: 1,
      exemplary_guidance: 'All negative paths covered',
    },
  ]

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
    mockRecordExerciseCompletion.mockResolvedValue({ created: true, error: null })
  })

  describe('createRubric', () => {
    it('creates a rubric with valid criteria and initial version', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: { id: 'rubric-uuid-1', version: 1 },
        error: null,
      })

      const res = await createRubric({
        courseId: 101,
        title: 'Midterm Coding Rubric',
        criteria: sampleCriteria,
        status: 'published',
      })

      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.rubricId).toBe('rubric-uuid-1')
        expect(res.data.version).toBe(1)
      }
      expect(mockSupabase.from).toHaveBeenCalledWith('rubrics')
      expect(mockSupabase.insertMock).toHaveBeenCalled()
    })

    it('rejects rubric creation with empty title', async () => {
      const res = await createRubric({
        courseId: 101,
        title: '   ',
        criteria: sampleCriteria,
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Rubric title is required')
      }
    })

    it('rejects unauthenticated non-staff user', async () => {
      mockRequireTeacherOrAdmin.mockRejectedValueOnce(new Error('Staff role required'))

      const res = await createRubric({
        courseId: 101,
        title: 'Hacker Rubric',
        criteria: sampleCriteria,
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Staff role required')
      }
    })
  })

  describe('updateRubric', () => {
    it('snapshots new immutable version when modifying published rubric', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: {
          id: 'rubric-uuid-1',
          version: 1,
          status: 'published',
          criteria: sampleCriteria,
          total_max_points: 100,
          grading_policy: 'auto_approve',
        },
        error: null,
      })

      const res = await updateRubric(101, 'rubric-uuid-1', {
        title: 'Updated Rubric Title',
        criteria: sampleCriteria,
      })

      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.version).toBe(2)
      }
      // Check that rubric_versions was updated
      expect(mockSupabase.from).toHaveBeenCalledWith('rubric_versions')
    })
  })

  describe('getTeacherRubric', () => {
    it('returns full rubric including secret guidance and version history for teacher', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: {
          id: 'rubric-uuid-1',
          title: 'Full Rubric',
          criteria: sampleCriteria,
        },
        error: null,
      })

      const res = await getTeacherRubric(101, 'rubric-uuid-1')
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.rubric.title).toBe('Full Rubric')
      }
    })
  })

  describe('getPendingReviewSubmissions', () => {
    it('returns submissions awaiting review in teacher tenant', async () => {
      mockSupabase.chain.select.mockReturnValueOnce(mockSupabase.chain)
      // Mock resolution of query
      (mockSupabase.chain as any).then = (fn: any) => fn({ data: [{ id: 'sub-1' }], error: null }) // eslint-disable-line @typescript-eslint/no-explicit-any

      const res = await getPendingReviewSubmissions(101)
      expect(res.success).toBe(true)
    })
  })

  describe('getStudentRubric', () => {
    it('returns sanitized rubric without exemplary guidance', async () => {
      const mockServerClient = createMockSupabase()
      mockServerClient.chain.single.mockResolvedValueOnce({
        data: {
          id: 'rubric-uuid-1',
          tenant_id: mockTenantId,
          title: 'Public Rubric',
          description: 'Visible to students',
          version: 1,
          status: 'published',
          total_max_points: 100,
          grading_policy: 'auto_approve',
          criteria: sampleCriteria,
        },
        error: null,
      })

      vi.doMock('@/lib/supabase/server', () => ({
        createClient: async () => mockServerClient,
      }))

      const res = await getStudentRubric('rubric-uuid-1')
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.rubric.title).toBe('Public Rubric')
        expect(
          (res.data.rubric.criteria[0] as unknown as Record<string, unknown>).exemplary_guidance
        ).toBeUndefined()
      }
    })
  })

  describe('submitInstructorReview', () => {
    const existingEvaluation = {
      id: 'eval-uuid-1',
      tenant_id: mockTenantId,
      exercise_id: 201,
      student_id: 'student-999',
      status: 'instructor_review_required',
      proposed_score: 65,
      final_score: null,
      exercises: { course_id: 101, passing_score: 70 },
    }

    it('approves grade and transitions status with audit logging', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: existingEvaluation,
        error: null,
      })

      const res = await submitInstructorReview({
        evaluationId: 'eval-uuid-1',
        decision: 'approve',
        justification: 'Code quality and edge handling verified manually',
      })

      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.status).toBe('approved_grade')
        expect(res.data.finalScore).toBe(65)
      }
      expect(mockAdminSupabase.from).toHaveBeenCalledWith('grading_audit_logs')
      expect(mockAdminSupabase.insertMock).toHaveBeenCalled()
    })

    it('adjusts grade and records passing completion when threshold met', async () => {
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: existingEvaluation,
        error: null,
      })

      const res = await submitInstructorReview({
        evaluationId: 'eval-uuid-1',
        decision: 'adjust',
        adjustedScore: 88,
        justification: 'Awarded partial credit for novel optimization approach',
      })

      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.status).toBe('instructor_adjusted_grade')
        expect(res.data.finalScore).toBe(88)
        expect(res.data.passed).toBe(true)
        expect(res.data.completionRecorded).toBe(true)
      }
      expect(mockRecordExerciseCompletion).toHaveBeenCalled()
    })

    it('rejects review submission without justification', async () => {
      const res = await submitInstructorReview({
        evaluationId: 'eval-uuid-1',
        decision: 'approve',
        justification: '   ',
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('justification is required')
      }
    })

    it('rejects invalid status transitions', async () => {
      // Evaluation is already finalized
      mockSupabase.chain.single.mockResolvedValueOnce({
        data: {
          ...existingEvaluation,
          status: 'rejected_evaluation',
        },
        error: null,
      })

      // Attempting to jump directly from rejected to approved without reassessment
      const res = await submitInstructorReview({
        evaluationId: 'eval-uuid-1',
        decision: 'approve',
        justification: 'Trying illegal jump',
      })

      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Invalid status transition')
      }
    })
  })
})
