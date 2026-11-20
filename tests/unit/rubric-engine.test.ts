import { describe, it, expect } from 'vitest'
import {
  validateRubricCriteria,
  sanitizeRubricForStudent,
  isValidStatusTransition,
  validateAndComputeRubricScores,
  type RubricCriterion,
  type Rubric,
  type CriterionScoreInput,
} from '@/lib/rubrics/rubric-engine'

describe('Rubric Engine & Review State Machine', () => {
  const sampleCriteria: RubricCriterion[] = [
    {
      id: 'crit-correctness',
      title: 'Algorithmic Correctness',
      description: 'Accurately computes target output',
      max_points: 40,
      weight: 1,
      exemplary_guidance: 'Solves all edge cases including 0 and negative inputs',
      unsatisfactory_guidance: 'Fails base cases',
    },
    {
      id: 'crit-style',
      title: 'Code Structure & Cleanliness',
      description: 'Follows idioms and best practices',
      max_points: 30,
      weight: 1,
      exemplary_guidance: 'Clean separation of concerns with meaningful identifiers',
    },
    {
      id: 'crit-efficiency',
      title: 'Computational Efficiency',
      description: 'Execution complexity within bounds',
      max_points: 30,
      weight: 1,
      exemplary_guidance: 'Runs in O(N) linear time',
    },
  ]

  describe('validateRubricCriteria', () => {
    it('validates a valid criterion set and sums points correctly', () => {
      const res = validateRubricCriteria(sampleCriteria)
      expect(res.valid).toBe(true)
      expect(res.totalPoints).toBe(100)
      expect(res.errors).toHaveLength(0)
    })

    it('rejects empty criteria list', () => {
      const res = validateRubricCriteria([])
      expect(res.valid).toBe(false)
      expect(res.errors[0]).toContain('At least one')
    })

    it('rejects duplicate criterion IDs', () => {
      const duplicates: RubricCriterion[] = [
        { id: 'crit-1', title: 'Part A', description: '', max_points: 50, weight: 1 },
        { id: 'crit-1', title: 'Part B', description: '', max_points: 50, weight: 1 },
      ]
      const res = validateRubricCriteria(duplicates)
      expect(res.valid).toBe(false)
      expect(res.errors[0]).toContain('Duplicate criterion ID')
    })

    it('rejects non-positive max points', () => {
      const invalid: RubricCriterion[] = [
        { id: 'crit-1', title: 'Part A', description: '', max_points: 0, weight: 1 },
      ]
      const res = validateRubricCriteria(invalid)
      expect(res.valid).toBe(false)
      expect(res.errors[0]).toContain('positive max points')
    })
  })

  describe('sanitizeRubricForStudent', () => {
    it('strips private exemplary guidance and notes before sending to student', () => {
      const rubric: Rubric = {
        id: '123e4567-e89b-12d3-a456-426614174000',
        tenant_id: 'tenant-1',
        title: 'Project Rubric',
        description: 'Semester assignment grading guide',
        version: 1,
        status: 'published',
        grading_policy: 'auto_approve',
        criteria: sampleCriteria,
        total_max_points: 100,
      }

      const sanitized = sanitizeRubricForStudent(rubric)
      expect(sanitized.id).toBe(rubric.id)
      expect(sanitized.title).toBe(rubric.title)
      expect(sanitized.criteria).toHaveLength(3)

      // Ensure private notes are completely stripped
      const firstCriterion = sanitized.criteria[0] as unknown as Record<string, unknown>
      expect(firstCriterion.exemplary_guidance).toBeUndefined()
      expect(firstCriterion.unsatisfactory_guidance).toBeUndefined()
      expect(firstCriterion.partial_guidance).toBeUndefined()
    })
  })

  describe('isValidStatusTransition', () => {
    it('permits authorized workflow transitions', () => {
      expect(isValidStatusTransition('pending_evaluation', 'ai_evaluation_in_progress')).toBe(true)
      expect(isValidStatusTransition('ai_evaluation_in_progress', 'ai_feedback_ready')).toBe(true)
      expect(isValidStatusTransition('ai_feedback_ready', 'approved_grade')).toBe(true)
      expect(isValidStatusTransition('ai_feedback_ready', 'instructor_review_required')).toBe(true)
      expect(isValidStatusTransition('instructor_review_required', 'instructor_adjusted_grade')).toBe(true)
      expect(isValidStatusTransition('approved_grade', 'finalized_grade')).toBe(true)
      expect(isValidStatusTransition('instructor_adjusted_grade', 'finalized_grade')).toBe(true)
    })

    it('blocks illegal status skips', () => {
      expect(isValidStatusTransition('pending_evaluation', 'finalized_grade')).toBe(false)
      expect(isValidStatusTransition('ai_evaluation_in_progress', 'finalized_grade')).toBe(false)
      expect(isValidStatusTransition('instructor_review_required', 'pending_evaluation')).toBe(false)
    })
  })

  describe('validateAndComputeRubricScores', () => {
    it('computes exact points and percentage score for valid criterion scores', () => {
      const scores: CriterionScoreInput[] = [
        { criterion_id: 'crit-correctness', points_awarded: 35 }, // out of 40
        { criterion_id: 'crit-style', points_awarded: 25 },       // out of 30
        { criterion_id: 'crit-efficiency', points_awarded: 30 },  // out of 30
      ]

      const res = validateAndComputeRubricScores(sampleCriteria, scores)
      expect(res.valid).toBe(true)
      expect(res.rawTotalPoints).toBe(90)
      expect(res.maxTotalPoints).toBe(100)
      expect(res.percentageScore).toBe(90)
      expect(res.errors).toHaveLength(0)
    })

    it('rejects scores that exceed criterion max_points', () => {
      const invalidScores: CriterionScoreInput[] = [
        { criterion_id: 'crit-correctness', points_awarded: 50 }, // max is 40!
        { criterion_id: 'crit-style', points_awarded: 20 },
        { criterion_id: 'crit-efficiency', points_awarded: 20 },
      ]

      const res = validateAndComputeRubricScores(sampleCriteria, invalidScores)
      expect(res.valid).toBe(false)
      expect(res.errors[0]).toContain('exceeds maximum')
    })

    it('rejects negative points awarded', () => {
      const invalidScores: CriterionScoreInput[] = [
        { criterion_id: 'crit-correctness', points_awarded: -5 },
        { criterion_id: 'crit-style', points_awarded: 20 },
        { criterion_id: 'crit-efficiency', points_awarded: 20 },
      ]

      const res = validateAndComputeRubricScores(sampleCriteria, invalidScores)
      expect(res.valid).toBe(false)
      expect(res.errors[0]).toContain('cannot be negative')
    })

    it('flags missing criteria in evaluation response', () => {
      const missingScores: CriterionScoreInput[] = [
        { criterion_id: 'crit-correctness', points_awarded: 30 },
      ]

      const res = validateAndComputeRubricScores(sampleCriteria, missingScores)
      expect(res.valid).toBe(false)
      expect(res.errors.some((e) => e.includes('Missing score'))).toBe(true)
    })
  })
})
