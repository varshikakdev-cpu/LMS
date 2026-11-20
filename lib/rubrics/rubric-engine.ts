import { z } from 'zod'

export type GradingPolicy = 'auto_approve' | 'require_review' | 'threshold_review'

export type EvaluationReviewStatus =
  | 'pending_evaluation'
  | 'ai_evaluation_in_progress'
  | 'ai_feedback_ready'
  | 'instructor_review_required'
  | 'approved_grade'
  | 'instructor_adjusted_grade'
  | 'rejected_evaluation'
  | 'reassessment_requested'
  | 'finalized_grade'

export const VALID_STATUS_TRANSITIONS: Record<EvaluationReviewStatus, readonly EvaluationReviewStatus[]> = {
  pending_evaluation: ['ai_evaluation_in_progress', 'rejected_evaluation'],
  ai_evaluation_in_progress: ['ai_feedback_ready', 'rejected_evaluation'],
  ai_feedback_ready: ['instructor_review_required', 'approved_grade', 'rejected_evaluation'],
  instructor_review_required: ['approved_grade', 'instructor_adjusted_grade', 'rejected_evaluation', 'reassessment_requested'],
  approved_grade: ['finalized_grade', 'instructor_adjusted_grade'],
  instructor_adjusted_grade: ['finalized_grade'],
  rejected_evaluation: ['reassessment_requested'],
  reassessment_requested: ['pending_evaluation'],
  finalized_grade: ['reassessment_requested'], // Reassessment may be granted by policy
} as const

export const RubricCriterionSchema = z.object({
  id: z.string().min(1, 'Criterion ID is required'),
  title: z.string().trim().min(1, 'Criterion title is required'),
  description: z.string().trim().default(''),
  max_points: z.number().int().positive('Max points must be positive'),
  weight: z.number().positive().default(1),
  exemplary_guidance: z.string().trim().optional(),
  partial_guidance: z.string().trim().optional(),
  unsatisfactory_guidance: z.string().trim().optional(),
})

export type RubricCriterion = z.infer<typeof RubricCriterionSchema>

export const RubricSchema = z.object({
  id: z.string().uuid().optional(),
  tenant_id: z.string(),
  course_id: z.number().optional().nullable(),
  exercise_id: z.number().optional().nullable(),
  exam_id: z.number().optional().nullable(),
  title: z.string().trim().min(1, 'Rubric title is required'),
  description: z.string().trim().optional().nullable(),
  version: z.number().int().positive().default(1),
  status: z.enum(['draft', 'published', 'archived']).default('draft'),
  grading_policy: z.enum(['auto_approve', 'require_review', 'threshold_review']).default('auto_approve'),
  criteria: z.array(RubricCriterionSchema).min(1, 'At least one criterion is required'),
  total_max_points: z.number().int().positive().default(100),
})

export type Rubric = z.infer<typeof RubricSchema>

export interface StudentSanitizedCriterion {
  id: string
  title: string
  description: string
  max_points: number
  weight: number
}

export interface StudentSanitizedRubric {
  id?: string
  title: string
  description: string | null
  version: number
  total_max_points: number
  criteria: StudentSanitizedCriterion[]
}

/**
 * Validates criteria list and verifies that total points equal the expected sum.
 */
export function validateRubricCriteria(criteria: RubricCriterion[]): {
  valid: boolean
  totalPoints: number
  errors: string[]
} {
  const errors: string[] = []
  if (!Array.isArray(criteria) || criteria.length === 0) {
    return { valid: false, totalPoints: 0, errors: ['At least one grading criterion is required'] }
  }

  const seenIds = new Set<string>()
  let totalPoints = 0

  for (let i = 0; i < criteria.length; i++) {
    const c = criteria[i]
    if (seenIds.has(c.id)) {
      errors.push(`Duplicate criterion ID: ${c.id}`)
    }
    seenIds.add(c.id)

    if (c.max_points <= 0) {
      errors.push(`Criterion "${c.title}" must have positive max points`)
    }
    totalPoints += c.max_points
  }

  return {
    valid: errors.length === 0,
    totalPoints,
    errors,
  }
}

/**
 * Strips secret exemplary guidance and instructor answer keys before student inspection.
 */
export function sanitizeRubricForStudent(rubric: Rubric): StudentSanitizedRubric {
  return {
    id: rubric.id,
    title: rubric.title,
    description: rubric.description ?? null,
    version: rubric.version,
    total_max_points: rubric.total_max_points,
    criteria: rubric.criteria.map((c) => ({
      id: c.id,
      title: c.title,
      description: c.description,
      max_points: c.max_points,
      weight: c.weight,
    })),
  }
}

/**
 * Validates whether a state transition between evaluation review statuses is permitted.
 */
export function isValidStatusTransition(
  from: EvaluationReviewStatus,
  to: EvaluationReviewStatus
): boolean {
  if (from === to) return true
  const allowed = VALID_STATUS_TRANSITIONS[from]
  return allowed ? allowed.includes(to) : false
}

export interface CriterionScoreInput {
  criterion_id: string
  points_awarded: number
  reasoning?: string
  strengths?: string[]
  improvements?: string[]
}

/**
 * Validates that criterion scores are within allowed rubric bounds and computes total score.
 */
export function validateAndComputeRubricScores(
  criteria: RubricCriterion[],
  scores: CriterionScoreInput[]
): {
  valid: boolean
  rawTotalPoints: number
  maxTotalPoints: number
  percentageScore: number
  errors: string[]
} {
  const errors: string[] = []
  const criterionMap = new Map(criteria.map((c) => [c.id, c]))
  let rawTotalPoints = 0
  let maxTotalPoints = 0

  criteria.forEach((c) => {
    maxTotalPoints += c.max_points
  })

  const scoreMap = new Map<string, number>()
  for (const s of scores) {
    const criterion = criterionMap.get(s.criterion_id)
    if (!criterion) {
      errors.push(`Score references unknown criterion: ${s.criterion_id}`)
      continue
    }

    if (s.points_awarded < 0) {
      errors.push(`Points awarded for "${criterion.title}" cannot be negative`)
    } else if (s.points_awarded > criterion.max_points) {
      errors.push(`Points awarded (${s.points_awarded}) exceeds maximum (${criterion.max_points}) for "${criterion.title}"`)
    }

    scoreMap.set(s.criterion_id, s.points_awarded)
    rawTotalPoints += Math.max(0, Math.min(criterion.max_points, s.points_awarded))
  }

  // Check if any criteria were omitted
  for (const c of criteria) {
    if (!scoreMap.has(c.id)) {
      errors.push(`Missing score for criterion: ${c.title} (${c.id})`)
    }
  }

  const percentageScore =
    maxTotalPoints > 0 ? Math.min(100, Math.max(0, Math.round((rawTotalPoints / maxTotalPoints) * 100))) : 0

  return {
    valid: errors.length === 0,
    rawTotalPoints,
    maxTotalPoints,
    percentageScore,
    errors,
  }
}
