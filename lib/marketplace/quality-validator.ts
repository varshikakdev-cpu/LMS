/**
 * Marketplace Course Quality Checklist & Validation Engine
 * Milestone 4 Slice 4.2
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { MarketplaceQualityChecklist, QualityChecklistItem } from './types'

export interface QualityValidationContext {
  course: {
    course_id: number
    title: string
    description: string | null
    short_description?: string | null
    thumbnail_url: string | null
    category_id: number | null
    learning_objectives: string[] | null
    status: string
  }
  publishedLessonsCount: number
  previewLessonsCount: number
  exercisesCount: number
  examsCount: number
}

/**
 * Pure evaluation function for quality checklist items.
 */
export function evaluateQualityChecklist(ctx: QualityValidationContext): MarketplaceQualityChecklist {
  const items: QualityChecklistItem[] = [
    {
      id: 'course_published',
      label: 'Institution Publication',
      description: 'Course must be published within your institution before marketplace listing.',
      passed: ctx.course.status === 'published',
      required: true,
      details: ctx.course.status === 'published' ? 'Course is published.' : `Current status: ${ctx.course.status}`,
    },
    {
      id: 'title_description',
      label: 'Title and Descriptions',
      description: 'Course title must be at least 5 characters and description at least 30 characters.',
      passed: Boolean(
        ctx.course.title &&
        ctx.course.title.trim().length >= 5 &&
        ctx.course.description &&
        ctx.course.description.trim().length >= 30
      ),
      required: true,
      details: ctx.course.description && ctx.course.description.trim().length >= 30
        ? 'Complete descriptions provided.'
        : 'Description is too brief (minimum 30 characters required).',
    },
    {
      id: 'thumbnail',
      label: 'Cover Thumbnail',
      description: 'High-resolution course cover thumbnail is required.',
      passed: Boolean(ctx.course.thumbnail_url && ctx.course.thumbnail_url.trim().length > 0),
      required: true,
      details: ctx.course.thumbnail_url ? 'Thumbnail provided.' : 'Missing cover image.',
    },
    {
      id: 'category',
      label: 'Academic Category',
      description: 'Course must be classified under an appropriate academic category.',
      passed: Boolean(ctx.course.category_id && ctx.course.category_id > 0),
      required: true,
      details: ctx.course.category_id ? 'Category assigned.' : 'No category selected.',
    },
    {
      id: 'learning_objectives',
      label: 'Learning Objectives',
      description: 'Course must define at least two clear learning competencies or outcomes.',
      passed: Boolean(
        ctx.course.learning_objectives &&
        Array.isArray(ctx.course.learning_objectives) &&
        ctx.course.learning_objectives.filter(obj => obj && obj.trim().length > 0).length >= 2
      ),
      required: true,
      details: ctx.course.learning_objectives && ctx.course.learning_objectives.length >= 2
        ? `${ctx.course.learning_objectives.length} objectives defined.`
        : 'At least 2 learning objectives required.',
    },
    {
      id: 'curriculum_completeness',
      label: 'Curriculum Lessons',
      description: 'Course must contain at least one published lesson.',
      passed: ctx.publishedLessonsCount >= 1,
      required: true,
      details: `${ctx.publishedLessonsCount} published lesson(s).`,
    },
    {
      id: 'free_preview',
      label: 'Free Preview Sample',
      description: 'At least one lesson must be marked as free preview for prospective learners.',
      passed: ctx.previewLessonsCount >= 1,
      required: true,
      details: `${ctx.previewLessonsCount} free preview lesson(s).`,
    },
    {
      id: 'assessments',
      label: 'Interactive Practice & Evaluation',
      description: 'Course should provide interactive exercises or examination checkpoints.',
      passed: ctx.exercisesCount > 0 || ctx.examsCount > 0,
      required: false, // Recommended, not strictly blocking
      details: `${ctx.exercisesCount} exercise(s), ${ctx.examsCount} exam(s).`,
    },
  ]

  const totalPoints = items.length
  const passedPoints = items.filter(item => item.passed).length
  const allRequiredPassed = items.filter(item => item.required).every(item => item.passed)
  const score = Math.round((passedPoints / totalPoints) * 100)

  return {
    courseId: ctx.course.course_id,
    score,
    allRequiredPassed,
    items,
  }
}

/**
 * Server-side loader that fetches full course context and evaluates quality checklist.
 */
export async function validateCourseMarketplaceQuality(
  courseId: number,
  tenantId: string
): Promise<MarketplaceQualityChecklist> {
  const admin = createAdminClient()

  // 1. Fetch course details
  const { data: course, error: courseError } = await admin
    .from('courses')
    .select('course_id, title, description, thumbnail_url, category_id, learning_objectives, status')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .single()

  if (courseError || !course) {
    throw new Error(`Course ${courseId} not found in tenant ${tenantId}`)
  }

  // 2. Fetch lesson counts
  const { data: lessons } = await admin
    .from('lessons')
    .select('id, is_preview')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .eq('status', 'published')

  const publishedLessonsCount = lessons?.length ?? 0
  const previewLessonsCount = lessons?.filter(l => l.is_preview).length ?? 0

  // 3. Fetch exercises count
  const { count: exercisesCount } = await admin
    .from('exercises')
    .select('id', { count: 'exact', head: true })
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .eq('status', 'published')

  // 4. Fetch exams count
  const { count: examsCount } = await admin
    .from('exams')
    .select('exam_id', { count: 'exact', head: true })
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .eq('status', 'published')

  return evaluateQualityChecklist({
    course,
    publishedLessonsCount,
    previewLessonsCount,
    exercisesCount: exercisesCount ?? 0,
    examsCount: examsCount ?? 0,
  })
}
