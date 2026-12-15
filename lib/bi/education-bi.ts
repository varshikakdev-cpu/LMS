export interface BiCourseInput {
  courseId: number
  title: string
  status: string | null
  enrollments: number
  lessons: number
  completions: number
  avgScore: number | null
}

export interface BiMetricsInput {
  totalLeads: number
  convertedLeads: number
  activeEnrollments: number
  distinctActiveLearners: number
  learnersWithProgress: number
  paidTransactionCount: number
  netRevenueCents: number
  currency: string
  courses: BiCourseInput[]
}

export interface EducationBiMetrics {
  funnel: {
    totalLeads: number
    convertedLeads: number
    leadConversionRatePct: number
    activeEnrollments: number
    paidTransactionCount: number
    netRevenueCents: number
    currency: string
  }
  retention: {
    distinctActiveLearners: number
    learnersWithProgress: number
    zeroProgressLearners: number
    overallCompletionRatePct: number
    avgExamScorePct: number | null
  }
  topCourses: Array<{
    courseId: number
    title: string
    enrollments: number
    completionRatePct: number
  }>
  attentionCourses: Array<{
    courseId: number
    title: string
    enrollments: number
    completionRatePct: number
  }>
}

/**
 * Computes deterministic Education Business Intelligence metrics from verified
 * CRM, enrollment, learning progress, assessment, and transaction records.
 */
export function computeEducationBiMetrics(input: BiMetricsInput): EducationBiMetrics {
  const leadConversionRatePct =
    input.totalLeads > 0
      ? Math.round((input.convertedLeads / input.totalLeads) * 1000) / 10
      : 0

  const zeroProgressLearners = Math.max(
    0,
    input.distinctActiveLearners - input.learnersWithProgress,
  )

  let totalPossibleCompletions = 0
  let totalActualCompletions = 0
  const scoredCourseAvgs: number[] = []

  const ranked = input.courses.map((c) => {
    const possible = c.enrollments * c.lessons
    totalPossibleCompletions += possible
    totalActualCompletions += c.completions
    if (typeof c.avgScore === 'number') {
      scoredCourseAvgs.push(c.avgScore)
    }
    const completionRatePct =
      possible > 0 ? Math.min(100, Math.round((c.completions / possible) * 1000) / 10) : 0
    return {
      courseId: c.courseId,
      title: c.title,
      enrollments: c.enrollments,
      completionRatePct,
    }
  })

  const overallCompletionRatePct =
    totalPossibleCompletions > 0
      ? Math.min(100, Math.round((totalActualCompletions / totalPossibleCompletions) * 1000) / 10)
      : 0

  const avgExamScorePct =
    scoredCourseAvgs.length > 0
      ? Math.round(
          (scoredCourseAvgs.reduce((sum, s) => sum + s, 0) / scoredCourseAvgs.length) * 10,
        ) / 10
      : null

  const activeCourses = ranked.filter((c) => c.enrollments > 0)
  const topCourses = [...activeCourses]
    .sort((a, b) => b.enrollments - a.enrollments || b.completionRatePct - a.completionRatePct)
    .slice(0, 3)

  const attentionCourses = [...activeCourses]
    .filter((c) => c.completionRatePct < 50)
    .sort((a, b) => a.completionRatePct - b.completionRatePct || b.enrollments - a.enrollments)
    .slice(0, 3)

  return {
    funnel: {
      totalLeads: input.totalLeads,
      convertedLeads: input.convertedLeads,
      leadConversionRatePct,
      activeEnrollments: input.activeEnrollments,
      paidTransactionCount: input.paidTransactionCount,
      netRevenueCents: input.netRevenueCents,
      currency: input.currency || 'USD',
    },
    retention: {
      distinctActiveLearners: input.distinctActiveLearners,
      learnersWithProgress: input.learnersWithProgress,
      zeroProgressLearners,
      overallCompletionRatePct,
      avgExamScorePct,
    },
    topCourses,
    attentionCourses,
  }
}

export function buildFallbackBiBriefing(metrics: EducationBiMetrics): string {
  const { funnel, retention, topCourses, attentionCourses } = metrics
  const revenueFormatted = `${funnel.currency.toUpperCase()} ${(funnel.netRevenueCents / 100).toFixed(2)}`
  const lines: string[] = [
    `Admissions & Revenue: ${funnel.totalLeads} enquiries generated ${funnel.convertedLeads} conversions (${funnel.leadConversionRatePct}%), with ${funnel.activeEnrollments} active enrollments and ${revenueFormatted} net revenue across ${funnel.paidTransactionCount} paid transactions.`,
    `Learner Retention: ${retention.learnersWithProgress} of ${retention.distinctActiveLearners} active learners have recorded lesson progress (${retention.zeroProgressLearners} with zero completions so far). Overall lesson completion is ${retention.overallCompletionRatePct}%.`,
  ]
  if (topCourses.length > 0) {
    lines.push(
      `Top Course: "${topCourses[0].title}" leads with ${topCourses[0].enrollments} enrollments (${topCourses[0].completionRatePct}% completion).`,
    )
  }
  if (attentionCourses.length > 0) {
    lines.push(
      `Recommended Action: Follow up on "${attentionCourses[0].title}" (${attentionCourses[0].completionRatePct}% completion) and nudge the ${retention.zeroProgressLearners} learners who have not started yet.`,
    )
  }
  return lines.join('\n\n')
}
