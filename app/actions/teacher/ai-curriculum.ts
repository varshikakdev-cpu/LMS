'use server'

import { generateText, Output } from 'ai'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createTenantAi } from '@/lib/ai/tenant-ai'
import { aiActionError } from '@/lib/ai/action-error'
import { extractSourceDocumentText } from '@/lib/ai/document-extractor'
import { sanitizeRetrievedChunkText } from '@/lib/ai/rag/security'
import { createAdminClient } from '@/lib/supabase/admin'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { checkCourseLimit } from '@/app/actions/teacher/courses'
import { courseLimitMessage } from '@/lib/billing/plan-limit-error'
import {
  getDurableIdempotencyResult,
  hashIdempotencyPayload,
  saveDurableIdempotencyResult,
} from '@/lib/ai/idempotency'

const curriculumBlueprintSchema = z.object({
  title: z.string().min(3).max(120),
  description: z.string().min(20).max(800),
  targetAudience: z.string().min(2).max(120),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  estimatedDuration: z.string().min(2).max(80),
  prerequisites: z.array(z.string().max(160)).max(6),
  learningObjectives: z.array(z.string().max(200)).min(2).max(8),
  modules: z
    .array(
      z.object({
        title: z.string().min(3).max(120),
        description: z.string().min(10).max(300),
        lessons: z
          .array(
            z.object({
              title: z.string().min(3).max(140),
              objective: z.string().min(10).max(240),
              estimatedMinutes: z.number().int().min(5).max(180),
              contentStub: z.string().min(40).max(2500),
            }),
          )
          .min(1)
          .max(5),
      }),
    )
    .min(1)
    .max(5),
})

export type CurriculumBlueprint = z.infer<typeof curriculumBlueprintSchema>

const RECENT_CURRICULUM_EXECUTIONS = new Map<
  string,
  {
    payloadHash: string
    result: { ok: true; courseId: number; moduleCount: number; lessonCount: number }
  }
>()

async function requireTeacherOrAdmin() {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || (role !== 'teacher' && role !== 'admin')) {
    throw new Error('Unauthorized: teacher or admin access required')
  }
  return { userId, tenantId, role }
}

export async function extractCurriculumSourceAction(formData: FormData) {
  await requireTeacherOrAdmin()
  const file = formData.get('file')
  if (!(file instanceof File)) {
    return { ok: false, error: 'Please select a PDF, Markdown, or TXT file.' }
  }
  return extractSourceDocumentText(file)
}

export async function proposeCurriculumBlueprint(input: {
  topic: string
  audience?: string
  difficulty?: 'beginner' | 'intermediate' | 'advanced'
  duration?: string
  language?: 'en' | 'es' | 'ta'
  objectives?: string
  prerequisites?: string
  sourceText?: string
  sourceFileName?: string
}): Promise<{
  ok: boolean
  aiPowered?: boolean
  blueprint?: CurriculumBlueprint
  error?: string
}> {
  const { userId, tenantId, role } = await requireTeacherOrAdmin()
  const topic = input.topic.trim()
  if (topic.length < 3) {
    return { ok: false, error: 'Please enter a course topic (at least 3 characters).' }
  }

  const languageName =
    input.language === 'ta' ? 'Tamil (தமிழ்)' : input.language === 'es' ? 'Spanish (Español)' : 'English'
  const safeSource = input.sourceText
    ? sanitizeRetrievedChunkText(input.sourceText, 16_000)
    : ''

  const ai = createTenantAi(tenantId, { actorId: userId })
  try {
    const { model } = await ai.getModelForFeature('starter_course')
    const { output } = await generateText({
      model,
      output: Output.object({ schema: curriculumBlueprintSchema }),
      system: `You are an expert instructional designer building structured, draft-only LMS courses.
Write all titles, descriptions, objectives, and lesson content in ${languageName}, keeping code identifiers clear.
When source material is provided, ground the curriculum in that source material and never fabricate citations.`,
      prompt: `Topic: ${topic}
Audience: ${input.audience?.trim() || 'Learners'}
Difficulty: ${input.difficulty || 'beginner'}
Duration: ${input.duration?.trim() || '4 weeks'}
${input.objectives?.trim() ? `Learning Objectives: ${input.objectives.trim()}` : ''}
${input.prerequisites?.trim() ? `Prerequisites: ${input.prerequisites.trim()}` : ''}
${safeSource ? `\nAuthorized Source Material (${input.sourceFileName || 'Uploaded Document'}):\n${safeSource}` : ''}

Create 2-4 modules with 2-3 lessons each (max 12 lessons total). Every lesson contentStub should include clear educational explanations, a practical example, and a "> TODO:" prompt for teacher review.`,
    })

    return { ok: true, aiPowered: true, blueprint: output }
  } catch (error) {
    const aiErr = await aiActionError(error, {
      tenantId,
      feature: 'starter_course',
      role,
      actorId: userId,
      providerId: ai.lastProviderId(),
    })
    return { ok: false, error: aiErr?.message ?? (error instanceof Error ? error.message : 'Failed to generate curriculum blueprint') }
  }
}

export async function createDraftCourseFromBlueprint(
  blueprint: CurriculumBlueprint,
  idempotencyKey?: string,
): Promise<{
  ok: boolean
  courseId?: number
  moduleCount?: number
  lessonCount?: number
  error?: string
}> {
  const { userId, tenantId } = await requireTeacherOrAdmin()

  const parsed = curriculumBlueprintSchema.safeParse(blueprint)
  if (!parsed.success) {
    return { ok: false, error: 'Invalid curriculum blueprint fields.' }
  }

  const totalLessons = parsed.data.modules.reduce((sum, m) => sum + m.lessons.length, 0)
  if (totalLessons > 20) {
    return { ok: false, error: 'Blueprint exceeds maximum 20 draft lessons per generation.' }
  }

  const trimmedKey = idempotencyKey?.trim()
  const payloadHash = hashIdempotencyPayload(parsed.data)
  if (trimmedKey) {
    const cached = RECENT_CURRICULUM_EXECUTIONS.get(`${tenantId}:${userId}:${trimmedKey}`)
    if (cached) {
      if (cached.payloadHash !== payloadHash) {
        return { ok: false, error: 'Idempotency key already used with a different curriculum payload.' }
      }
      return cached.result
    }
  }

  const adminClientForIdem = createAdminClient()
  if (trimmedKey) {
    const durableHit = await getDurableIdempotencyResult<{
      ok: true
      courseId: number
      moduleCount: number
      lessonCount: number
    }>(adminClientForIdem, {
      scope: 'curriculum',
      tenantId,
      userId,
      idempotencyKey: trimmedKey,
      payload: parsed.data,
    })
    if (durableHit.hit) {
      if (durableHit.mismatch) {
        return { ok: false, error: 'Idempotency key already used with a different curriculum payload.' }
      }
      return durableHit.result
    }
  }

  const limit = await checkCourseLimit()
  if (!limit.canCreate) {
    return { ok: false, error: courseLimitMessage(limit) }
  }

  const admin = createAdminClient()
  await admin.from('profiles').upsert({ id: userId }, { onConflict: 'id', ignoreDuplicates: true })

  // 1. Insert DRAFT course
  const { data: course, error: courseErr } = await admin
    .from('courses')
    .insert({
      title: parsed.data.title.trim(),
      description: parsed.data.description.trim(),
      thumbnail_url: null,
      category_id: null,
      author_id: userId,
      tenant_id: tenantId,
      status: 'draft',
    })
    .select('course_id')
    .single()

  if (courseErr || !course?.course_id) {
    return { ok: false, error: courseErr?.message || 'Failed to create draft course' }
  }

  // 2. Insert DRAFT modules + DRAFT lessons with rollback on failure
  let lessonSequence = 1
  let insertedLessons = 0
  try {
    for (let mIdx = 0; mIdx < parsed.data.modules.length; mIdx += 1) {
      const mod = parsed.data.modules[mIdx]
      const { data: insertedMod, error: modErr } = await admin
        .from('course_modules')
        .insert({
          course_id: course.course_id,
          tenant_id: tenantId,
          title: mod.title.trim(),
          description: mod.description.trim(),
          sequence: mIdx + 1,
          status: 'draft',
        })
        .select('id')
        .single()

      if (modErr || !insertedMod?.id) {
        throw new Error(modErr?.message || 'Failed to create module')
      }

      const lessonRows = mod.lessons.map((l) => ({
        course_id: course.course_id,
        module_id: insertedMod.id,
        tenant_id: tenantId,
        title: l.title.trim(),
        description: l.objective.trim(),
        content: l.contentStub.trim(),
        video_url: null,
        sequence: lessonSequence++,
        status: 'draft' as const,
        publish_at: null,
      }))

      const { error: lessonErr } = await admin.from('lessons').insert(lessonRows)
      if (lessonErr) throw new Error(lessonErr.message)
      insertedLessons += lessonRows.length
    }
  } catch (err) {
    await admin.from('courses').delete().eq('course_id', course.course_id).eq('tenant_id', tenantId)
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to create curriculum drafts' }
  }

  revalidatePath('/[locale]/dashboard/teacher/courses', 'page')
  revalidatePath('/[locale]/dashboard/admin/courses', 'page')

  const result = {
    ok: true as const,
    courseId: course.course_id,
    moduleCount: parsed.data.modules.length,
    lessonCount: insertedLessons,
  }
  if (trimmedKey) {
    RECENT_CURRICULUM_EXECUTIONS.set(`${tenantId}:${userId}:${trimmedKey}`, {
      payloadHash,
      result,
    })
    await saveDurableIdempotencyResult(adminClientForIdem, {
      scope: 'curriculum',
      tenantId,
      userId,
      idempotencyKey: trimmedKey,
      payload: parsed.data,
      result,
    })
  }
  return result
}

export async function regenerateLessonDraft(input: {
  lessonId: number
  action: 'regenerate_summary' | 'simplify' | 'add_examples' | 'translate' | 'expand_topic'
  targetLanguage?: 'en' | 'es' | 'ta'
}): Promise<{
  ok: boolean
  previewContent?: string
  error?: string
}> {
  const { userId, tenantId, role } = await requireTeacherOrAdmin()
  const admin = createAdminClient()

  const { data: lesson } = await admin
    .from('lessons')
    .select('id, title, description, content, course_id')
    .eq('id', input.lessonId)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (!lesson) {
    return { ok: false, error: 'Lesson not found in this organization.' }
  }

  const languageName =
    input.targetLanguage === 'ta'
      ? 'Tamil (தமிழ்)'
      : input.targetLanguage === 'es'
        ? 'Spanish (Español)'
        : 'English'

  const instructionByAction: Record<typeof input.action, string> = {
    regenerate_summary: 'Write a concise, clear lesson summary with 3-5 key takeaways.',
    simplify: 'Rewrite the lesson explanation in simpler, beginner-friendly language without losing accuracy.',
    add_examples: 'Keep the core explanation and add 2 practical, real-world examples.',
    translate: `Translate the lesson cleanly into ${languageName}, keeping code snippets and technical identifiers intact.`,
    expand_topic: 'Expand this lesson with step-by-step explanations, common mistakes, and practice prompts.',
  }

  const ai = createTenantAi(tenantId, { actorId: userId })
  try {
    const { model } = await ai.getModelForFeature('starter_course')
    const { text } = await generateText({
      model,
      system:
        'You are a careful curriculum editor. Return clean Markdown only (no raw HTML script tags). Do not overwrite anything automatically.',
      prompt: `Lesson Title: ${lesson.title}
Task: ${instructionByAction[input.action]}

Existing Lesson Content:
${String(lesson.content ?? '').slice(0, 12_000)}`,
      maxOutputTokens: 1400,
    })

    return { ok: true, previewContent: text.trim() }
  } catch (error) {
    const aiErr = await aiActionError(error, {
      tenantId,
      feature: 'starter_course',
      role,
      actorId: userId,
      providerId: ai.lastProviderId(),
    })
    return { ok: false, error: aiErr?.message ?? (error instanceof Error ? error.message : 'Failed to generate curriculum blueprint') }
  }
}
