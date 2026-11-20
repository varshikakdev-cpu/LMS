import { describe, it, expect } from 'vitest'
import {
  calculateRemainingSeconds,
  isAttemptTimedOut,
  sanitizeQuestionsForStudent,
  evaluateQuestionAnswer,
  evaluateExamSubmission,
  type ExamKeyedQuestion,
} from '@/lib/exams/assessment-engine'

describe('Assessment & Examination Engine Core (Slice 3.1)', () => {
  describe('Server-Authoritative Timer & Deadline Calculations', () => {
    it('calculates remaining seconds correctly for future expiration', () => {
      const future = new Date(Date.now() + 120 * 1000) // 120 seconds in future
      const remaining = calculateRemainingSeconds(future)
      expect(remaining).toBeGreaterThanOrEqual(118)
      expect(remaining).toBeLessThanOrEqual(121)
    })

    it('clamps remaining seconds to 0 when expired', () => {
      const past = new Date(Date.now() - 30 * 1000) // 30 seconds ago
      const remaining = calculateRemainingSeconds(past)
      expect(remaining).toBe(0)
    })

    it('detects timeout with grace period', () => {
      const active = new Date(Date.now() + 10 * 1000)
      const justExpired = new Date(Date.now() - 20 * 1000)
      const wellExpired = new Date(Date.now() - 120 * 1000)

      // Active is never timed out
      expect(isAttemptTimedOut(active, 60)).toBe(false)
      // Expired 20s ago is within 60s grace period -> false
      expect(isAttemptTimedOut(justExpired, 60)).toBe(false)
      // Expired 120s ago exceeds 60s grace period -> true
      expect(isAttemptTimedOut(wellExpired, 60)).toBe(true)
    })
  })

  describe('Question Sanitization & Academic Integrity', () => {
    const rawQuestions: ExamKeyedQuestion[] = [
      {
        question_id: 101,
        question_text: 'What is the capital of France?',
        question_type: 'multiple_choice',
        points_possible: 10,
        sequence: 1,
        options: [
          { option_id: 1, option_text: 'Paris', is_correct: true },
          { option_id: 2, option_text: 'London', is_correct: false },
          { option_id: 3, option_text: 'Berlin', is_correct: false },
        ],
        correct_option_ids: [1],
        correct_answer: 'Paris',
        grading_rubric: 'Secret rubric: look for exact spelling of Paris',
      },
      {
        question_id: 102,
        question_text: 'Is Python dynamically typed?',
        question_type: 'true_false',
        points_possible: 5,
        sequence: 2,
        correct_answer: 'true',
        grading_rubric: 'Answer must be true',
      },
    ]

    it('strips all answer keys, secret option flags, and grading rubrics for student views', () => {
      const sanitized = sanitizeQuestionsForStudent(rawQuestions)
      expect(sanitized).toHaveLength(2)

      const q1 = sanitized[0] as unknown as Record<string, unknown>
      expect(q1.question_id).toBe(101)
      expect(q1.question_text).toBe('What is the capital of France?')
      expect(q1.correct_answer).toBeUndefined()
      expect(q1.correct_option_ids).toBeUndefined()
      expect(q1.grading_rubric).toBeUndefined()

      // Options must have no is_correct flag
      const q1Options = (sanitized[0].options ?? []) as unknown as Record<string, unknown>[]
      expect(q1Options).toHaveLength(3)
      for (const opt of q1Options) {
        expect(opt.is_correct).toBeUndefined()
        expect(opt.option_id).toBeDefined()
        expect(opt.option_text).toBeDefined()
      }

      const q2 = sanitized[1] as unknown as Record<string, unknown>
      expect(q2.correct_answer).toBeUndefined()
      expect(q2.grading_rubric).toBeUndefined()
    })
  })

  describe('Deterministic Objective Scoring', () => {
    it('evaluates multiple choice questions correctly', () => {
      const mcQuestion: ExamKeyedQuestion = {
        question_id: 1,
        question_text: 'Select A',
        question_type: 'multiple_choice',
        points_possible: 10,
        sequence: 1,
        correct_option_ids: [10],
      }

      // Correct answer
      const correct = evaluateQuestionAnswer(mcQuestion, '10')
      expect(correct.is_correct).toBe(true)
      expect(correct.points_earned).toBe(10)

      // Incorrect answer
      const incorrect = evaluateQuestionAnswer(mcQuestion, '11')
      expect(incorrect.is_correct).toBe(false)
      expect(incorrect.points_earned).toBe(0)
    })

    it('evaluates true/false questions correctly with case-insensitivity', () => {
      const tfQuestion: ExamKeyedQuestion = {
        question_id: 2,
        question_text: 'Is water wet?',
        question_type: 'true_false',
        points_possible: 5,
        sequence: 2,
        correct_answer: 'true',
      }

      expect(evaluateQuestionAnswer(tfQuestion, 'true').is_correct).toBe(true)
      expect(evaluateQuestionAnswer(tfQuestion, 'TRUE').is_correct).toBe(true)
      expect(evaluateQuestionAnswer(tfQuestion, 'false').is_correct).toBe(false)
      expect(evaluateQuestionAnswer(tfQuestion, '').is_correct).toBe(false)
    })

    it('evaluates multi-select questions with exact match and partial credit', () => {
      const multiQuestion: ExamKeyedQuestion = {
        question_id: 3,
        question_text: 'Select primary colors',
        question_type: 'multi_select',
        points_possible: 10,
        sequence: 3,
        correct_option_ids: [101, 102], // Red, Blue
      }

      // Exact match
      const exact = evaluateQuestionAnswer(multiQuestion, [101, 102])
      expect(exact.is_correct).toBe(true)
      expect(exact.points_earned).toBe(10)

      // Partial match (selected 101 only)
      const partial = evaluateQuestionAnswer(multiQuestion, [101])
      expect(partial.is_correct).toBe(false)
      expect(partial.points_earned).toBe(5)

      // Wrong selection with penalty (101 and 999) -> (1 correct - 1 incorrect) / 2 = 0
      const penalized = evaluateQuestionAnswer(multiQuestion, [101, 999])
      expect(penalized.is_correct).toBe(false)
      expect(penalized.points_earned).toBe(0)
    })

    it('evaluates short-answer questions matching exact text or keywords', () => {
      const saQuestion: ExamKeyedQuestion = {
        question_id: 4,
        question_text: 'What is the keyword for asynchronous functions in JS?',
        question_type: 'short_answer',
        points_possible: 10,
        sequence: 4,
        correct_answer: 'async',
        expected_keywords: ['async'],
      }

      // Exact match
      const exact = evaluateQuestionAnswer(saQuestion, 'async')
      expect(exact.is_correct).toBe(true)
      expect(exact.points_earned).toBe(10)

      // Trimmed and case-insensitive
      const trimmed = evaluateQuestionAnswer(saQuestion, '  Async  ')
      expect(trimmed.is_correct).toBe(true)
      expect(trimmed.points_earned).toBe(10)

      // Incorrect
      const wrong = evaluateQuestionAnswer(saQuestion, 'await')
      expect(wrong.is_correct).toBe(false)
      expect(wrong.points_earned).toBe(0)
    })
  })

  describe('Full Exam Evaluation & Passing Thresholds', () => {
    const examQuestions: ExamKeyedQuestion[] = [
      {
        question_id: 1,
        question_text: 'Q1',
        question_type: 'multiple_choice',
        points_possible: 10,
        sequence: 1,
        correct_option_ids: [1],
      },
      {
        question_id: 2,
        question_text: 'Q2',
        question_type: 'true_false',
        points_possible: 10,
        sequence: 2,
        correct_answer: 'true',
      },
      {
        question_id: 3,
        question_text: 'Q3',
        question_type: 'short_answer',
        points_possible: 10,
        sequence: 3,
        correct_answer: 'sql',
      },
    ]

    it('calculates score percentage and verifies passing status at 70% threshold', () => {
      // 2 out of 3 correct (20/30 pts = 66.67%) -> FAILS at 70% threshold
      const result66 = evaluateExamSubmission({
        questions: examQuestions,
        answers: { 1: '1', 2: 'true', 3: 'nosql' },
        passingScorePercentage: 70.0,
      })

      expect(result66.totalPointsPossible).toBe(30)
      expect(result66.totalPointsEarned).toBe(20)
      expect(result66.scorePercentage).toBe(66.67)
      expect(result66.passed).toBe(false)

      // 3 out of 3 correct (30/30 pts = 100%) -> PASSES
      const result100 = evaluateExamSubmission({
        questions: examQuestions,
        answers: { 1: '1', 2: 'true', 3: 'sql' },
        passingScorePercentage: 70.0,
      })

      expect(result100.totalPointsPossible).toBe(30)
      expect(result100.totalPointsEarned).toBe(30)
      expect(result100.scorePercentage).toBe(100)
      expect(result100.passed).toBe(true)
    })
  })
})
