import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock dependencies before importing
const mockAuthenticateUser = vi.fn()
const mockHasCourseAccess = vi.fn()
const mockCreateAdminClient = vi.fn()
const mockLoadExamQuestions = vi.fn()

vi.mock('@/lib/actions/utils', () => ({
  actionHandler: async (fn: () => Promise<unknown>) => {
    try {
      const data = await fn()
      return { success: true, data }
    } catch (err: unknown) {
      return { success: false, error: (err as Error).message || 'Action failed' }
    }
  },
  authenticateUser: () => mockAuthenticateUser(),
}))

vi.mock('@/lib/services/course-access', () => ({
  hasCourseAccess: (...args: unknown[]) => mockHasCourseAccess(...args),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => mockCreateAdminClient(),
}))

vi.mock('@/lib/exams/grade', () => ({
  loadExamQuestions: (...args: unknown[]) => mockLoadExamQuestions(...args),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

import {
  startExamAttempt,
  saveExamAttemptProgress,
  submitExamAttempt,
  getExamAttemptResult,
} from '@/app/actions/student/assessment'

describe('Student Assessment Server Actions (Slice 3.1)', () => {
  const mockTenantId = 'tenant-test-uuid'
  const mockUserId = 'student-test-uuid'
  const courseId = 101
  const examId = 201

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('startExamAttempt', () => {
    it('denies unauthenticated callers', async () => {
      mockAuthenticateUser.mockRejectedValueOnce(new Error('Unauthorized'))
      const res = await startExamAttempt(courseId, examId)
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toBe('Unauthorized')
      }
    })

    it('denies callers without valid course entitlement', async () => {
      mockAuthenticateUser.mockResolvedValueOnce({
        userId: mockUserId,
        tenantId: mockTenantId,
        supabase: {},
      })
      mockHasCourseAccess.mockResolvedValueOnce(false)

      const res = await startExamAttempt(courseId, examId)
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Course enrollment or access grant required')
      }
    })

    it('resumes existing in_progress attempt without creating a duplicate', async () => {
      const activeAttempt = {
        id: 'attempt-active-1',
        exam_id: examId,
        student_id: mockUserId,
        tenant_id: mockTenantId,
        attempt_number: 1,
        started_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 1800 * 1000).toISOString(), // 30 min remaining
        status: 'in_progress',
        saved_answers: { 1: 'Paris' },
      }

      const examData = {
        exam_id: examId,
        course_id: courseId,
        title: 'Midterm Assessment',
        description: 'Test description',
        duration: 30,
        status: 'published',
        max_attempts: 2,
        passing_score_percentage: 70,
        shuffle_questions: false,
        shuffle_options: false,
      }

      const mockSupabase = {
        from: vi.fn((table: string) => {
          if (table === 'exams') {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: examData, error: null }),
            }
          }
          if (table === 'exam_attempts') {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              maybeSingle: vi.fn().mockResolvedValue({ data: activeAttempt, error: null }),
            }
          }
          return {}
        }),
      }

      mockAuthenticateUser.mockResolvedValueOnce({
        userId: mockUserId,
        tenantId: mockTenantId,
        supabase: mockSupabase,
      })
      mockHasCourseAccess.mockResolvedValueOnce(true)
      mockLoadExamQuestions.mockResolvedValueOnce({
        ok: true,
        questions: [
          {
            question_id: 1,
            question_text: 'What is Paris?',
            question_type: 'multiple_choice',
            points: 10,
            options: [{ option_id: 1, option_text: 'City' }],
          },
        ],
      })

      const res = await startExamAttempt(courseId, examId)
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.attemptId).toBe('attempt-active-1')
        expect(res.data.isResumed).toBe(true)
        expect(res.data.savedAnswers).toEqual({ 1: 'Paris' })
      }
    })

    it('rejects attempt creation when max_attempts is reached', async () => {
      const examData = {
        exam_id: examId,
        course_id: courseId,
        title: 'Final Exam',
        duration: 60,
        status: 'published',
        max_attempts: 1, // Only 1 attempt allowed
        passing_score_percentage: 70,
      }

      const mockSupabase = {
        from: vi.fn((table: string) => {
          if (table === 'exams') {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: examData, error: null }),
            }
          }
          if (table === 'exam_attempts') {
            return {
              select: vi.fn((_cols: string, opts?: { count?: string }) => {
                if (opts?.count === 'exact') {
                  return {
                    eq: vi.fn().mockReturnThis(),
                    in: vi.fn().mockResolvedValue({ count: 1, error: null }), // 1 attempt already used
                  }
                }
                return {
                  eq: vi.fn().mockReturnThis(),
                  maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                }
              }),
            }
          }
          return {}
        }),
      }

      mockAuthenticateUser.mockResolvedValueOnce({
        userId: mockUserId,
        tenantId: mockTenantId,
        supabase: mockSupabase,
      })
      mockHasCourseAccess.mockResolvedValueOnce(true)

      const res = await startExamAttempt(courseId, examId)
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Maximum attempt limit (1) reached')
      }
    })
  })

  describe('saveExamAttemptProgress', () => {
    it('saves answers for a valid active attempt', async () => {
      const activeAttempt = {
        id: 'attempt-save-1',
        expires_at: new Date(Date.now() + 600 * 1000).toISOString(),
        status: 'in_progress',
      }

      const mockSupabase = {
        from: vi.fn(() => ({
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({ data: activeAttempt, error: null }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
        })),
      }

      mockAuthenticateUser.mockResolvedValueOnce({
        userId: mockUserId,
        tenantId: mockTenantId,
        supabase: mockSupabase,
      })

      const res = await saveExamAttemptProgress('attempt-save-1', { 1: 'answer-a' })
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.success).toBe(true)
      }
    })

    it('rejects progress saving if attempt is expired', async () => {
      const expiredAttempt = {
        id: 'attempt-expired-1',
        expires_at: new Date(Date.now() - 60 * 1000).toISOString(), // Expired 60s ago
        status: 'in_progress',
      }

      const mockSupabase = {
        from: vi.fn(() => ({
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({ data: expiredAttempt, error: null }),
        })),
      }

      mockAuthenticateUser.mockResolvedValueOnce({
        userId: mockUserId,
        tenantId: mockTenantId,
        supabase: mockSupabase,
      })

      const res = await saveExamAttemptProgress('attempt-expired-1', { 1: 'answer-a' })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error).toContain('Assessment time limit has expired')
      }
    })
  })

  describe('submitExamAttempt', () => {
    it('deterministically evaluates answers and records passing score', async () => {
      const attempt = {
        id: 'attempt-submit-1',
        exam_id: examId,
        expires_at: new Date(Date.now() + 600 * 1000).toISOString(),
        status: 'in_progress',
        attempt_number: 1,
      }

      const examData = {
        exam_id: examId,
        course_id: courseId,
        passing_score_percentage: 70,
      }

      const mockUpdate = vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      })

      const mockSupabase = {
        from: vi.fn((table: string) => {
          if (table === 'exam_attempts') {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: attempt, error: null }),
              update: mockUpdate,
            }
          }
          if (table === 'exams') {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({ data: examData, error: null }),
            }
          }
          return {}
        }),
      }

      const mockAdmin = {
        from: vi.fn(() => ({
          upsert: vi.fn().mockResolvedValue({ error: null }),
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: { submission_id: 999 }, error: null }),
        })),
      }

      mockAuthenticateUser.mockResolvedValueOnce({
        userId: mockUserId,
        tenantId: mockTenantId,
        supabase: mockSupabase,
      })
      mockCreateAdminClient.mockReturnValue(mockAdmin)

      mockLoadExamQuestions.mockResolvedValueOnce({
        ok: true,
        questions: [
          {
            question_id: 1,
            question_text: 'What is 2+2?',
            question_type: 'multiple_choice',
            points: 10,
            options: [
              { option_id: 4, option_text: '4', is_correct: true },
              { option_id: 5, option_text: '5', is_correct: false },
            ],
            correct_option_ids: [4],
          },
        ],
      })

      const res = await submitExamAttempt('attempt-submit-1', { 1: '4' })
      expect(res.success).toBe(true)
      if (res.success) {
        const data = res.data as { score: number; passed: boolean; status: string }
        expect(data.score).toBe(100)
        expect(data.passed).toBe(true)
        expect(data.status).toBe('submitted')
      }
      expect(mockUpdate).toHaveBeenCalled()
    })
  })

  describe('getExamAttemptResult', () => {
    it('retrieves completed attempt score and verifies retake eligibility', async () => {
      const attempt = {
        id: 'attempt-result-1',
        exam_id: examId,
        attempt_number: 1,
        status: 'submitted',
        score: 60,
        passed: false,
        points_earned: 6,
        points_possible: 10,
        feedback: {},
        submitted_at: new Date().toISOString(),
      }

      const mockSupabase = {
        from: vi.fn((table: string) => {
          if (table === 'exam_attempts') {
            return {
              select: vi.fn((_cols: string, opts?: { count?: string }) => {
                if (opts?.count === 'exact') {
                  return {
                    eq: vi.fn().mockReturnThis(),
                    in: vi.fn().mockResolvedValue({ count: 1, error: null }),
                  }
                }
                return {
                  eq: vi.fn().mockReturnThis(),
                  single: vi.fn().mockResolvedValue({ data: attempt, error: null }),
                }
              }),
            }
          }
          if (table === 'exams') {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              single: vi.fn().mockResolvedValue({
                data: { max_attempts: 2, passing_score_percentage: 70 },
                error: null,
              }),
            }
          }
          return {}
        }),
      }

      mockAuthenticateUser.mockResolvedValueOnce({
        userId: mockUserId,
        tenantId: mockTenantId,
        supabase: mockSupabase,
      })

      const res = await getExamAttemptResult('attempt-result-1')
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.score).toBe(60)
        expect(res.data.passed).toBe(false)
        expect(res.data.canRetake).toBe(true) // 1 attempt used out of 2 allowed
        expect(res.data.attemptsRemaining).toBe(1)
      }
    })
  })
})
