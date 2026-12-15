import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  buildFallbackBiBriefing,
  computeEducationBiMetrics,
} from '@/lib/bi/education-bi'

const mockGetCurrentUserId = vi.fn()
const mockGetCurrentTenantId = vi.fn()
const mockGetUserRole = vi.fn()

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentUserId: () => mockGetCurrentUserId(),
  getCurrentTenantId: () => mockGetCurrentTenantId(),
}))

vi.mock('@/lib/supabase/get-user-role', () => ({
  getUserRole: () => mockGetUserRole(),
}))

describe('Milestone 19 — Education Business Intelligence', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('computes funnel, retention, and course rankings deterministically', () => {
    const metrics = computeEducationBiMetrics({
      totalLeads: 40,
      convertedLeads: 10,
      activeEnrollments: 12,
      distinctActiveLearners: 10,
      learnersWithProgress: 7,
      paidTransactionCount: 8,
      netRevenueCents: 160000,
      currency: 'USD',
      courses: [
        {
          courseId: 1,
          title: 'Python Foundations',
          status: 'published',
          enrollments: 8,
          lessons: 5,
          completions: 30, // 75%
          avgScore: 88,
        },
        {
          courseId: 2,
          title: 'Applied SQL',
          status: 'published',
          enrollments: 4,
          lessons: 5,
          completions: 4, // 20%
          avgScore: 72,
        },
      ],
    })

    expect(metrics.funnel.leadConversionRatePct).toBe(25)
    expect(metrics.retention.zeroProgressLearners).toBe(3)
    expect(metrics.retention.overallCompletionRatePct).toBe(56.7)
    expect(metrics.retention.avgExamScorePct).toBe(80)
    expect(metrics.topCourses[0].courseId).toBe(1)
    expect(metrics.attentionCourses[0].courseId).toBe(2)

    const briefing = buildFallbackBiBriefing(metrics)
    expect(briefing).toContain('40 enquiries generated 10 conversions (25%)')
    expect(briefing).toContain('USD 1600.00')
    expect(briefing).toContain('Applied SQL')
  })

  it('handles empty zero-state metrics safely without NaN', () => {
    const metrics = computeEducationBiMetrics({
      totalLeads: 0,
      convertedLeads: 0,
      activeEnrollments: 0,
      distinctActiveLearners: 0,
      learnersWithProgress: 0,
      paidTransactionCount: 0,
      netRevenueCents: 0,
      currency: 'USD',
      courses: [],
    })

    expect(metrics.funnel.leadConversionRatePct).toBe(0)
    expect(metrics.retention.overallCompletionRatePct).toBe(0)
    expect(metrics.retention.avgExamScorePct).toBeNull()
    expect(metrics.topCourses).toEqual([])
    expect(metrics.attentionCourses).toEqual([])
  })

  it('rejects non-admin callers on generateExecutiveBiBriefingAction', async () => {
    mockGetCurrentUserId.mockResolvedValueOnce('teacher-1')
    mockGetCurrentTenantId.mockResolvedValueOnce('tenant-1')
    mockGetUserRole.mockResolvedValueOnce('teacher')

    const { generateExecutiveBiBriefingAction } = await import(
      '@/app/actions/admin/business-intelligence'
    )

    const metrics = computeEducationBiMetrics({
      totalLeads: 1,
      convertedLeads: 1,
      activeEnrollments: 1,
      distinctActiveLearners: 1,
      learnersWithProgress: 1,
      paidTransactionCount: 1,
      netRevenueCents: 1000,
      currency: 'USD',
      courses: [],
    })

    const res = await generateExecutiveBiBriefingAction(metrics)
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/unauthorized/i)
  })
})
