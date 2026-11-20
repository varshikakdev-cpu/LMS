/**
 * Assessment & Examination Engine Core
 * Milestone 3 Slice 3.1
 *
 * Provides:
 * - Deterministic objective scoring for multiple-choice, true/false, multi-select, and short-answer questions
 * - Server-authoritative timer evaluation and deadline calculations
 * - Strict question sanitization (stripping answer keys and secret rubrics from student views)
 * - Safe question and option shuffling (Fisher-Yates)
 * - Attempt state machine transitions (in_progress -> submitted / timed_out)
 * - Result and rubric feedback generation
 */

export type QuestionType =
  | 'multiple_choice'
  | 'true_false'
  | 'multi_select'
  | 'short_answer'
  | 'free_text'

export interface SanitizedOption {
  option_id: number
  option_text: string
}

export interface SanitizedQuestion {
  question_id: number
  question_text: string
  question_type: QuestionType
  points_possible: number
  sequence: number
  options?: SanitizedOption[]
}

export interface ExamKeyedQuestion {
  question_id: number
  question_text: string
  question_type: QuestionType
  points_possible: number
  sequence: number
  options?: Array<{
    option_id: number
    option_text: string
    is_correct?: boolean | null
  }>
  correct_answer?: string | null
  correct_option_ids?: number[]
  expected_keywords?: string[]
  grading_rubric?: string | null
}

export interface QuestionGradingResult {
  question_id: number
  question_type: QuestionType
  points_earned: number
  points_possible: number
  is_correct: boolean
  student_answer: string | string[]
  feedback?: string
}

export interface ExamEvaluationSummary {
  totalPointsPossible: number
  totalPointsEarned: number
  scorePercentage: number
  passed: boolean
  passingThreshold: number
  questionResults: Record<number, QuestionGradingResult>
}

/**
 * Computes remaining time in seconds from a server-authoritative expiration timestamp.
 * Returns 0 if already expired.
 */
export function calculateRemainingSeconds(expiresAt: string | Date): number {
  const expiryMs = typeof expiresAt === 'string' ? new Date(expiresAt).getTime() : expiresAt.getTime()
  const nowMs = Date.now()
  const diffSeconds = Math.floor((expiryMs - nowMs) / 1000)
  return Math.max(0, diffSeconds)
}

/**
 * Checks whether an attempt has exceeded its allotted time limit,
 * allowing a configurable grace period (default: 60s) for network latency.
 */
export function isAttemptTimedOut(expiresAt: string | Date, graceSeconds = 60): boolean {
  const expiryMs = typeof expiresAt === 'string' ? new Date(expiresAt).getTime() : expiresAt.getTime()
  const graceMs = graceSeconds * 1000
  return Date.now() > expiryMs + graceMs
}

/**
 * Strips all correct answers, secret option flags, and grading rubrics
 * to ensure answer keys are never sent to a student during an active exam.
 */
export function sanitizeQuestionsForStudent(
  questions: ExamKeyedQuestion[],
  options?: { shuffleQuestions?: boolean; shuffleOptions?: boolean }
): SanitizedQuestion[] {
  let processed = questions.map((q) => {
    const sanitized: SanitizedQuestion = {
      question_id: q.question_id,
      question_text: q.question_text,
      question_type: q.question_type,
      points_possible: q.points_possible || 10,
      sequence: q.sequence,
    }

    if (q.options && q.options.length > 0) {
      let opts = q.options.map((opt) => ({
        option_id: opt.option_id,
        option_text: opt.option_text,
      }))

      if (options?.shuffleOptions) {
        opts = shuffleArray(opts)
      }

      sanitized.options = opts
    }

    return sanitized
  })

  if (options?.shuffleQuestions) {
    processed = shuffleArray(processed)
  } else {
    processed.sort((a, b) => a.sequence - b.sequence)
  }

  return processed
}

/**
 * Fisher-Yates array shuffling algorithm.
 */
export function shuffleArray<T>(array: T[]): T[] {
  const copy = [...array]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = copy[i]
    copy[i] = copy[j]
    copy[j] = temp
  }
  return copy
}

/**
 * Deterministically grades a single objective or semi-objective question.
 */
export function evaluateQuestionAnswer(
  question: ExamKeyedQuestion,
  rawAnswer: unknown
): QuestionGradingResult {
  const pointsPossible = question.points_possible || 10
  const qType = question.question_type

  // 1. Multiple Choice (single select)
  if (qType === 'multiple_choice') {
    const studentOptionId = Number(rawAnswer)
    const correctOptionIds = question.correct_option_ids ?? []

    // Fallback: check options array if correct_option_ids is empty
    let isCorrect = false
    if (correctOptionIds.length > 0) {
      isCorrect = correctOptionIds.includes(studentOptionId)
    } else if (question.options) {
      const correctOpt = question.options.find((o) => o.is_correct)
      isCorrect = correctOpt ? correctOpt.option_id === studentOptionId : false
    }

    return {
      question_id: question.question_id,
      question_type: qType,
      points_earned: isCorrect ? pointsPossible : 0,
      points_possible: pointsPossible,
      is_correct: isCorrect,
      student_answer: String(rawAnswer ?? ''),
      feedback: isCorrect ? 'Correct!' : 'Incorrect option selected.',
    }
  }

  // 2. True / False
  if (qType === 'true_false') {
    const studentStr = String(rawAnswer ?? '').trim().toLowerCase()
    let expectedStr = (question.correct_answer ?? '').trim().toLowerCase()

    if (!expectedStr && question.options) {
      const correctOpt = question.options.find((o) => o.is_correct)
      if (correctOpt) {
        expectedStr = correctOpt.option_text.trim().toLowerCase()
      }
    }

    const isCorrect = studentStr.length > 0 && studentStr === expectedStr

    return {
      question_id: question.question_id,
      question_type: qType,
      points_earned: isCorrect ? pointsPossible : 0,
      points_possible: pointsPossible,
      is_correct: isCorrect,
      student_answer: studentStr,
      feedback: isCorrect ? 'Correct!' : `Expected: ${expectedStr || 'valid true/false'}.`,
    }
  }

  // 3. Multi-Select (checkboxes)
  if (qType === 'multi_select') {
    let studentIds: number[] = []
    if (Array.isArray(rawAnswer)) {
      studentIds = rawAnswer.map((id) => Number(id)).filter((id) => !Number.isNaN(id))
    } else if (typeof rawAnswer === 'string') {
      try {
        const parsed = JSON.parse(rawAnswer)
        if (Array.isArray(parsed)) {
          studentIds = parsed.map((id) => Number(id)).filter((id) => !Number.isNaN(id))
        } else {
          studentIds = rawAnswer.split(',').map((s) => Number(s.trim())).filter((id) => !Number.isNaN(id))
        }
      } catch {
        studentIds = rawAnswer.split(',').map((s) => Number(s.trim())).filter((id) => !Number.isNaN(id))
      }
    }

    let correctIds = question.correct_option_ids ?? []
    if (correctIds.length === 0 && question.options) {
      correctIds = question.options.filter((o) => o.is_correct).map((o) => o.option_id)
    }

    const studentSet = new Set(studentIds)
    const correctSet = new Set(correctIds)

    // Check exact set equality
    const isExactMatch =
      studentSet.size === correctSet.size &&
      [...correctSet].every((id) => studentSet.has(id))

    // Partial credit calculation: correct selections - incorrect selections
    let pointsEarned = 0
    if (isExactMatch) {
      pointsEarned = pointsPossible
    } else if (correctSet.size > 0 && studentSet.size > 0) {
      let correctPicks = 0
      let incorrectPicks = 0

      studentSet.forEach((id) => {
        if (correctSet.has(id)) correctPicks++
        else incorrectPicks++
      })

      const netRatio = Math.max(0, (correctPicks - incorrectPicks) / correctSet.size)
      pointsEarned = Math.round(netRatio * pointsPossible * 100) / 100
    }

    return {
      question_id: question.question_id,
      question_type: qType,
      points_earned: pointsEarned,
      points_possible: pointsPossible,
      is_correct: isExactMatch,
      student_answer: studentIds.map(String),
      feedback: isExactMatch
        ? 'All correct options selected!'
        : pointsEarned > 0
          ? `Partially correct (${pointsEarned}/${pointsPossible} pts).`
          : 'Incorrect options selected.',
    }
  }

  // 4. Short Answer
  if (qType === 'short_answer') {
    const studentStr = String(rawAnswer ?? '').trim().toLowerCase()
    const targetAnswer = (question.correct_answer ?? '').trim().toLowerCase()
    const keywords = (question.expected_keywords ?? []).map((k) => k.trim().toLowerCase())

    let isCorrect = false
    let pointsEarned = 0

    if (studentStr.length > 0) {
      if (targetAnswer && studentStr === targetAnswer) {
        // Exact match
        isCorrect = true
        pointsEarned = pointsPossible
      } else if (keywords.length > 0) {
        // Keyword containment
        const matchedKeywords = keywords.filter((kw) => studentStr.includes(kw))
        if (matchedKeywords.length === keywords.length) {
          isCorrect = true
          pointsEarned = pointsPossible
        } else if (matchedKeywords.length > 0) {
          pointsEarned = Math.round((matchedKeywords.length / keywords.length) * pointsPossible * 100) / 100
          isCorrect = pointsEarned >= pointsPossible * 0.75
        }
      }
    }

    return {
      question_id: question.question_id,
      question_type: qType,
      points_earned: pointsEarned,
      points_possible: pointsPossible,
      is_correct: isCorrect,
      student_answer: studentStr,
      feedback: isCorrect
        ? 'Correct answer!'
        : pointsEarned > 0
          ? `Partial match (${pointsEarned}/${pointsPossible} pts).`
          : 'Answer did not match expected criteria.',
    }
  }

  // 5. Free Text (default placeholder until reviewed/AI-graded)
  const studentText = String(rawAnswer ?? '').trim()
  const hasContent = studentText.length > 0

  return {
    question_id: question.question_id,
    question_type: qType,
    points_earned: 0, // Pending grading
    points_possible: pointsPossible,
    is_correct: false,
    student_answer: studentText,
    feedback: hasContent
      ? 'Submitted for instructor review.'
      : 'No response provided.',
  }
}

/**
 * Evaluates an entire submission against the exam's questions and scoring rules.
 */
export function evaluateExamSubmission({
  questions,
  answers,
  passingScorePercentage = 70.0,
}: {
  questions: ExamKeyedQuestion[]
  answers: Record<number | string, unknown>
  passingScorePercentage?: number
}): ExamEvaluationSummary {
  const questionResults: Record<number, QuestionGradingResult> = {}
  let totalPointsPossible = 0
  let totalPointsEarned = 0

  for (const q of questions) {
    const rawAnswer = answers[q.question_id] ?? answers[String(q.question_id)]
    const result = evaluateQuestionAnswer(q, rawAnswer)

    questionResults[q.question_id] = result
    totalPointsPossible += result.points_possible
    totalPointsEarned += result.points_earned
  }

  const scorePercentage =
    totalPointsPossible > 0
      ? Math.round((totalPointsEarned / totalPointsPossible) * 10000) / 100
      : 0

  const passed = scorePercentage >= passingScorePercentage

  return {
    totalPointsPossible,
    totalPointsEarned,
    scorePercentage,
    passed,
    passingThreshold: passingScorePercentage,
    questionResults,
  }
}
