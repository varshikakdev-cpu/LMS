import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetCurrentUserId = vi.fn()
const mockGetCurrentTenantId = vi.fn()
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
}))

describe('Milestone 13-B — Adaptive Learning Intelligence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUserId.mockResolvedValue('student-1')
    mockGetCurrentTenantId.mockResolvedValue('tenant-1')
  })

  it('returns empty state for a new student with no published lessons', async () => {
    const { buildAdaptiveLearningProfile } = await import('@/lib/learning/adaptive-engine')
    const profile = buildAdaptiveLearningProfile({
      lessons: [],
      completions: [],
      scores: [],
    })
    expect(profile.isEmpty).toBe(true)
    expect(profile.dailyPlan).toEqual([])
  })

  it('excludes draft and future-released lessons and never treats ungraded (score: null) as failed', async () => {
    const { buildAdaptiveLearningProfile } = await import('@/lib/learning/adaptive-engine')
    const now = new Date('2026-12-14T12:00:00.000Z')

    const profile = buildAdaptiveLearningProfile({
      now,
      lessons: [
        {
          id: 1,
          courseId: 10,
          courseTitle: 'Python 101',
          title: 'Variables',
          sequence: 1,
          status: 'published',
        },
        {
          id: 2,
          courseId: 10,
          courseTitle: 'Python 101',
          title: 'Loops',
          sequence: 2,
          status: 'published',
        },
        {
          id: 3,
          courseId: 10,
          courseTitle: 'Python 101',
          title: 'Secret Draft',
          sequence: 3,
          status: 'draft',
        },
        {
          id: 4,
          courseId: 10,
          courseTitle: 'Python 101',
          title: 'Future Lesson',
          sequence: 4,
          status: 'published',
          publishAt: '2026-12-20T00:00:00.000Z',
        },
      ],
      completions: [{ lessonId: 1, completedAt: '2026-12-10T10:00:00.000Z' }],
      scores: [
        // Ungraded submission must NOT mark lesson 1 as needs_revision
        { courseId: 10, lessonId: 1, label: 'Quiz 1', score: null, kind: 'exercise' },
      ],
    })

    // Only published & released lessons (1 and 2) appear
    expect(profile.topics.map((t) => t.lessonId)).toEqual([1, 2])
    // Completed lesson without graded score = insufficient_evidence (never fabricated mastery)
    expect(profile.topics[0]?.masteryStatus).toBe('insufficient_evidence')
    expect(profile.topics[1]?.masteryStatus).toBe('not_started')
    expect(profile.counts.needs_revision).toBe(0)
    // Spaced revision (4 days >= 3d) + next lesson (2) recommended
    expect(profile.recommendations.some((r) => r.id === 'rev-1-3')).toBe(true)
    expect(profile.recommendations.some((r) => r.id === 'next-lesson-2')).toBe(true)
  })

  it('identifies weak topics (< 70%) and respects dailyMinutes, dismiss, and snooze', async () => {
    const { buildAdaptiveLearningProfile } = await import('@/lib/learning/adaptive-engine')
    const now = new Date('2026-12-14T12:00:00.000Z')

    const profile = buildAdaptiveLearningProfile({
      now,
      lessons: [
        {
          id: 11,
          courseId: 20,
          courseTitle: 'Data Structures',
          title: 'Recursion',
          sequence: 1,
          status: 'published',
          estimatedMinutes: 15,
        },
        {
          id: 12,
          courseId: 20,
          courseTitle: 'Data Structures',
          title: 'Trees',
          sequence: 2,
          status: 'published',
          estimatedMinutes: 20,
        },
      ],
      completions: [{ lessonId: 11, completedAt: '2026-12-13T10:00:00.000Z' }],
      scores: [
        { courseId: 20, lessonId: 11, label: 'Recursion Lab', score: 45, kind: 'exercise' },
      ],
      preferences: {
        dailyMinutes: 15,
        dismissedIds: ['next-lesson-12'],
        completedRevisionIds: [],
        snoozedUntilById: {},
      },
    })

    expect(profile.counts.needs_revision).toBe(1)
    expect(profile.recommendations.map((r) => r.id)).toEqual(['weak-lesson-11'])
    expect(profile.totalPlannedMinutes).toBe(15)
  })

  it('rejects unauthenticated callers on student adaptive actions and scopes prefs to (tenantId, userId)', async () => {
    mockGetCurrentUserId.mockResolvedValue(null)
    const { getStudentAdaptiveProfile, updateStudyPreferencesAction } = await import(
      '@/app/actions/student/adaptive-learning'
    )

    await expect(getStudentAdaptiveProfile()).rejects.toThrow(/Unauthorized/)
    expect(await updateStudyPreferencesAction({ dailyMinutes: 45 })).toEqual({
      ok: false,
      error: 'Unauthorized',
    })

    mockGetCurrentUserId.mockResolvedValue('student-42')
    const upsertMock = vi.fn().mockResolvedValue({ error: null })
    mockAdminFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null }) }),
        }),
      }),
      upsert: upsertMock,
    })

    const okRes = await updateStudyPreferencesAction({ dailyMinutes: 45 })
    expect(okRes).toEqual({ ok: true })
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        tenant_id: 'tenant-1',
        setting_key: 'adaptive_prefs_student-42',
      }),
      { onConflict: 'tenant_id,setting_key' },
    )
  })
})
