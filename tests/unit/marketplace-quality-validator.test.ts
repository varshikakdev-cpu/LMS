import { describe, it, expect } from 'vitest'
import { evaluateQualityChecklist, type QualityValidationContext } from '@/lib/marketplace/quality-validator'

describe('Marketplace Quality Checklist & Validation Engine', () => {
  const validContext: QualityValidationContext = {
    course: {
      course_id: 101,
      title: 'Advanced Machine Learning and Deep Neural Networks',
      description: 'Comprehensive graduate-level coursework on neural network architectures and reinforcement learning.',
      short_description: 'Neural networks, Transformers, and RL.',
      thumbnail_url: 'https://images.example.com/ml-thumb.jpg',
      category_id: 2,
      learning_objectives: [
        'Understand Backpropagation and Gradient Descent',
        'Implement Transformer Attention Mechanisms',
        'Train Deep Q-Networks',
      ],
      status: 'published',
    },
    publishedLessonsCount: 12,
    previewLessonsCount: 2,
    exercisesCount: 5,
    examsCount: 1,
  }

  it('validates a complete, compliant course with 100% score and allRequiredPassed = true', () => {
    const checklist = evaluateQualityChecklist(validContext)

    expect(checklist.courseId).toBe(101)
    expect(checklist.allRequiredPassed).toBe(true)
    expect(checklist.score).toBe(100)
    expect(checklist.items.every(i => i.passed)).toBe(true)
  })

  it('rejects an unpublished course from marketplace eligibility', () => {
    const context: QualityValidationContext = {
      ...validContext,
      course: {
        ...validContext.course,
        status: 'draft', // Course is draft in tenant
      },
    }

    const checklist = evaluateQualityChecklist(context)

    expect(checklist.allRequiredPassed).toBe(false)
    const item = checklist.items.find(i => i.id === 'course_published')
    expect(item?.passed).toBe(false)
    expect(item?.required).toBe(true)
  })

  it('rejects courses with inadequate or overly brief descriptions', () => {
    const context: QualityValidationContext = {
      ...validContext,
      course: {
        ...validContext.course,
        description: 'Too short', // < 30 chars
      },
    }

    const checklist = evaluateQualityChecklist(context)

    expect(checklist.allRequiredPassed).toBe(false)
    const item = checklist.items.find(i => i.id === 'title_description')
    expect(item?.passed).toBe(false)
  })

  it('rejects courses missing a high-resolution cover thumbnail', () => {
    const context: QualityValidationContext = {
      ...validContext,
      course: {
        ...validContext.course,
        thumbnail_url: null,
      },
    }

    const checklist = evaluateQualityChecklist(context)

    expect(checklist.allRequiredPassed).toBe(false)
    const item = checklist.items.find(i => i.id === 'thumbnail')
    expect(item?.passed).toBe(false)
  })

  it('rejects courses without at least two learning objectives', () => {
    const context: QualityValidationContext = {
      ...validContext,
      course: {
        ...validContext.course,
        learning_objectives: ['Only one objective provided'],
      },
    }

    const checklist = evaluateQualityChecklist(context)

    expect(checklist.allRequiredPassed).toBe(false)
    const item = checklist.items.find(i => i.id === 'learning_objectives')
    expect(item?.passed).toBe(false)
  })

  it('rejects courses with 0 published lessons or 0 free preview lessons', () => {
    // 0 lessons
    const zeroLessonsContext: QualityValidationContext = {
      ...validContext,
      publishedLessonsCount: 0,
      previewLessonsCount: 0,
    }
    const res1 = evaluateQualityChecklist(zeroLessonsContext)
    expect(res1.allRequiredPassed).toBe(false)
    expect(res1.items.find(i => i.id === 'curriculum_completeness')?.passed).toBe(false)

    // Has lessons but 0 preview
    const zeroPreviewContext: QualityValidationContext = {
      ...validContext,
      publishedLessonsCount: 5,
      previewLessonsCount: 0,
    }
    const res2 = evaluateQualityChecklist(zeroPreviewContext)
    expect(res2.allRequiredPassed).toBe(false)
    expect(res2.items.find(i => i.id === 'free_preview')?.passed).toBe(false)
  })

  it('considers interactive assessments recommended but non-blocking', () => {
    const context: QualityValidationContext = {
      ...validContext,
      exercisesCount: 0,
      examsCount: 0,
    }

    const checklist = evaluateQualityChecklist(context)

    // All required still pass because assessments item is required: false
    expect(checklist.allRequiredPassed).toBe(true)
    const assessmentItem = checklist.items.find(i => i.id === 'assessments')
    expect(assessmentItem?.passed).toBe(false)
    expect(assessmentItem?.required).toBe(false)
    expect(checklist.score).toBeLessThan(100)
  })
})
