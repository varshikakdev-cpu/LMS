/**
 * Deterministic Adaptive Learning Intelligence Engine (Milestone 13-B).
 *
 * Uses verified educational records (lesson completions, views, graded exams,
 * exercises, and checkpoints) to classify understanding transparently and build
 * a personalized study plan without requiring AI calls on dashboard load.
 */

export type MasteryStatus =
  | 'not_started'
  | 'in_progress'
  | 'demonstrated_understanding'
  | 'needs_revision'
  | 'insufficient_evidence'

export type RecommendationType =
  | 'next_lesson'
  | 'revise_weak_topic'
  | 'spaced_revision'
  | 'complete_assessment'

export interface AdaptiveLessonInput {
  id: number
  courseId: number
  courseTitle: string
  title: string
  sequence: number
  status: string
  publishAt?: string | null
  estimatedMinutes?: number | null
}

export interface AdaptiveCompletionInput {
  lessonId: number
  completedAt: string
}

export interface AdaptiveScoreInput {
  courseId: number
  lessonId?: number | null
  label: string
  score: number | null // null = ungraded / pending, NEVER treated as failed
  kind: 'exam' | 'exercise' | 'checkpoint'
}

export interface StudyPreferences {
  dailyMinutes: 15 | 30 | 45 | 60
  dismissedIds: string[]
  completedRevisionIds: string[]
  snoozedUntilById: Record<string, string>
}

export const DEFAULT_STUDY_PREFERENCES: StudyPreferences = {
  dailyMinutes: 30,
  dismissedIds: [],
  completedRevisionIds: [],
  snoozedUntilById: {},
}

export interface TopicLearningState {
  lessonId: number
  courseId: number
  courseTitle: string
  title: string
  masteryStatus: MasteryStatus
  evidenceNote: string
}

export interface StudyRecommendation {
  id: string
  type: RecommendationType
  courseId: number
  courseTitle: string
  lessonId?: number
  title: string
  reason: string
  estimatedMinutes: number
  href: string
  aristotlePrompt: string
}

export interface AdaptiveLearningProfile {
  isEmpty: boolean
  counts: Record<MasteryStatus, number>
  topics: TopicLearningState[]
  recommendations: StudyRecommendation[]
  dailyPlan: StudyRecommendation[]
  totalPlannedMinutes: number
}

const PASSING_SCORE = 70
const REVISION_INTERVAL_DAYS = [3, 7, 14] as const

export function isLessonAccessible(lesson: AdaptiveLessonInput, now: Date): boolean {
  if (lesson.status !== 'published') return false
  if (!lesson.publishAt) return true
  const publishMs = new Date(lesson.publishAt).getTime()
  return !Number.isFinite(publishMs) || publishMs <= now.getTime()
}

export function buildAdaptiveLearningProfile(params: {
  lessons: AdaptiveLessonInput[]
  completions: AdaptiveCompletionInput[]
  viewedLessonIds?: number[]
  scores: AdaptiveScoreInput[]
  preferences?: StudyPreferences
  now?: Date
}): AdaptiveLearningProfile {
  const now = params.now ?? new Date()
  const prefs = params.preferences ?? DEFAULT_STUDY_PREFERENCES
  const dismissedSet = new Set(prefs.dismissedIds)
  const completedRevSet = new Set(prefs.completedRevisionIds)
  const viewedSet = new Set(params.viewedLessonIds ?? [])
  const completionMap = new Map<number, string>()
  for (const c of params.completions) {
    completionMap.set(c.lessonId, c.completedAt)
  }

  const accessibleLessons = params.lessons
    .filter((l) => isLessonAccessible(l, now))
    .sort((a, b) => a.courseId - b.courseId || a.sequence - b.sequence || a.id - b.id)

  const counts: Record<MasteryStatus, number> = {
    not_started: 0,
    in_progress: 0,
    demonstrated_understanding: 0,
    needs_revision: 0,
    insufficient_evidence: 0,
  }

  const topics: TopicLearningState[] = []
  const recommendations: StudyRecommendation[] = []

  // Group scores by lessonId (when available) and courseId
  const scoresByLesson = new Map<number, AdaptiveScoreInput[]>()
  const weakCourseScores: AdaptiveScoreInput[] = []
  for (const s of params.scores) {
    if (s.score === null) continue // Unattempted or ungraded: never treated as failed
    if (s.lessonId != null) {
      const list = scoresByLesson.get(s.lessonId) ?? []
      list.push(s)
      scoresByLesson.set(s.lessonId, list)
    } else if (s.score < PASSING_SCORE) {
      weakCourseScores.push(s)
    }
  }

  const nextLessonPerCourse = new Map<number, AdaptiveLessonInput>()

  for (const lesson of accessibleLessons) {
    const completedAt = completionMap.get(lesson.id)
    const isViewed = viewedSet.has(lesson.id)
    const lessonScores = scoresByLesson.get(lesson.id) ?? []
    const hasLowScore = lessonScores.some((s) => (s.score ?? 100) < PASSING_SCORE)
    const hasPassingScore = lessonScores.some((s) => (s.score ?? 0) >= PASSING_SCORE)

    let masteryStatus: MasteryStatus
    let evidenceNote: string

    if (hasLowScore) {
      masteryStatus = 'needs_revision'
      const lowest = Math.min(...lessonScores.map((s) => s.score ?? 100))
      evidenceNote = `Graded score ${lowest}% (below ${PASSING_SCORE}% target)`
    } else if (completedAt && hasPassingScore) {
      masteryStatus = 'demonstrated_understanding'
      evidenceNote = 'Lesson completed with passing assessment evidence'
    } else if (completedAt) {
      masteryStatus = 'insufficient_evidence'
      evidenceNote = 'Lesson completed; no graded check recorded yet'
    } else if (isViewed) {
      masteryStatus = 'in_progress'
      evidenceNote = 'Lesson viewed, completion pending'
    } else {
      masteryStatus = 'not_started'
      evidenceNote = 'Not started yet'
    }

    counts[masteryStatus] += 1
    topics.push({
      lessonId: lesson.id,
      courseId: lesson.courseId,
      courseTitle: lesson.courseTitle,
      title: lesson.title,
      masteryStatus,
      evidenceNote,
    })

    if (!completedAt && !nextLessonPerCourse.has(lesson.courseId)) {
      nextLessonPerCourse.set(lesson.courseId, lesson)
    }

    // 1. Weak-topic revision recommendation
    if (masteryStatus === 'needs_revision') {
      recommendations.push({
        id: `weak-lesson-${lesson.id}`,
        type: 'revise_weak_topic',
        courseId: lesson.courseId,
        courseTitle: lesson.courseTitle,
        lessonId: lesson.id,
        title: `Revise: ${lesson.title}`,
        reason: evidenceNote,
        estimatedMinutes: Math.max(10, Math.min(30, lesson.estimatedMinutes ?? 15)),
        href: `/dashboard/student/courses/${lesson.courseId}/lessons/${lesson.id}`,
        aristotlePrompt: `Help me revise "${lesson.title}" with simple explanations and 2 practice questions.`,
      })
    }

    // 2. Deterministic spaced-repetition cue (3d / 7d / 14d) for completed lessons
    if (completedAt && masteryStatus !== 'needs_revision') {
      const daysSince = Math.floor((now.getTime() - new Date(completedAt).getTime()) / 86_400_000)
      const dueInterval = [...REVISION_INTERVAL_DAYS]
        .reverse()
        .find((d) => daysSince >= d && !completedRevSet.has(`rev-${lesson.id}-${d}`))
      if (dueInterval) {
        recommendations.push({
          id: `rev-${lesson.id}-${dueInterval}`,
          type: 'spaced_revision',
          courseId: lesson.courseId,
          courseTitle: lesson.courseTitle,
          lessonId: lesson.id,
          title: `Quick ${dueInterval}-day review: ${lesson.title}`,
          reason: `Completed ${daysSince} days ago — short recall keeps concepts fresh (optional)`,
          estimatedMinutes: 10,
          href: `/dashboard/student/courses/${lesson.courseId}/lessons/${lesson.id}`,
          aristotlePrompt: `Quiz me with 2 quick recall questions on "${lesson.title}".`,
        })
      }
    }
  }

  // 3. Course-level weak assessment recommendations (exams / exercises without lessonId)
  for (const weak of weakCourseScores) {
    recommendations.push({
      id: `weak-course-${weak.courseId}-${weak.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      type: 'complete_assessment',
      courseId: weak.courseId,
      courseTitle: '',
      title: `Practice weak area: ${weak.label}`,
      reason: `Previous graded ${weak.kind} score was ${weak.score}% (below ${PASSING_SCORE}%)`,
      estimatedMinutes: 20,
      href: `/dashboard/student/courses/${weak.courseId}`,
      aristotlePrompt: `I scored ${weak.score}% on "${weak.label}". Help me review the core concepts and practice.`,
    })
  }

  // 4. Next available lesson per course
  for (const nextLesson of nextLessonPerCourse.values()) {
    recommendations.push({
      id: `next-lesson-${nextLesson.id}`,
      type: 'next_lesson',
      courseId: nextLesson.courseId,
      courseTitle: nextLesson.courseTitle,
      lessonId: nextLesson.id,
      title: `Continue: ${nextLesson.title}`,
      reason: 'Next uncompleted lesson in your course sequence',
      estimatedMinutes: Math.max(10, Math.min(60, nextLesson.estimatedMinutes ?? 20)),
      href: `/dashboard/student/courses/${nextLesson.courseId}/lessons/${nextLesson.id}`,
      aristotlePrompt: `Summarize key prerequisites before I start "${nextLesson.title}".`,
    })
  }

  // Filter out dismissed or actively snoozed recommendations
  const visibleRecommendations = recommendations.filter((rec) => {
    if (dismissedSet.has(rec.id)) return false
    const snoozeIso = prefs.snoozedUntilById[rec.id]
    if (snoozeIso && new Date(snoozeIso).getTime() > now.getTime()) return false
    return true
  })

  // Pack daily study plan within student's dailyMinutes budget
  const dailyPlan: StudyRecommendation[] = []
  let totalPlannedMinutes = 0
  for (const rec of visibleRecommendations) {
    if (dailyPlan.length > 0 && totalPlannedMinutes + rec.estimatedMinutes > prefs.dailyMinutes) {
      continue
    }
    dailyPlan.push(rec)
    totalPlannedMinutes += rec.estimatedMinutes
    if (totalPlannedMinutes >= prefs.dailyMinutes) break
  }

  return {
    isEmpty: accessibleLessons.length === 0,
    counts,
    topics,
    recommendations: visibleRecommendations,
    dailyPlan,
    totalPlannedMinutes,
  }
}
