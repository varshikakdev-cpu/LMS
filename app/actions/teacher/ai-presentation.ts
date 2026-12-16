'use server'

import { generateText, Output } from 'ai'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createTenantAi } from '@/lib/ai/tenant-ai'
import { aiActionError } from '@/lib/ai/action-error'
import { sanitizeRetrievedChunkText } from '@/lib/ai/rag/security'
import {
  buildFallbackPresentationDeck,
  formatPresentationDeckAsMarkdown,
  presentationDeckSchema,
  type PresentationDeck,
} from '@/lib/ai/presentation-deck'
import { createAdminClient } from '@/lib/supabase/admin'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'

const generateInputSchema = z.object({
  topic: z.string().trim().min(3).max(200),
  audience: z.string().trim().min(2).max(120).optional(),
  language: z.enum(['en', 'es', 'ta']).optional(),
  slideCount: z.number().int().min(4).max(10).optional(),
  sourceText: z.string().max(12000).optional(),
})

async function requireTeacherOrAdmin() {
  const [userId, tenantId, role] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
  ])
  if (!userId || !tenantId || (role !== 'teacher' && role !== 'admin')) {
    throw new Error('Unauthorized: teacher or admin access required')
  }
  return { userId, tenantId, role }
}

export async function generatePresentationDeckAction(input: {
  topic: string
  audience?: string
  language?: 'en' | 'es' | 'ta'
  slideCount?: number
  sourceText?: string
}): Promise<{
  ok: boolean
  deck?: PresentationDeck
  aiGenerated?: boolean
  fallbackReason?: string
  error?: string
}> {
  try {
    const { userId, tenantId, role } = await requireTeacherOrAdmin()
    const parsed = generateInputSchema.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: 'Please provide a valid topic (at least 3 characters).' }
    }

    const topic = parsed.data.topic
    const audience = parsed.data.audience || 'Students & Self-Paced Learners'
    const language = parsed.data.language || 'en'
    const slideCount = parsed.data.slideCount ?? 6
    const safeSource = parsed.data.sourceText
      ? sanitizeRetrievedChunkText(parsed.data.sourceText.slice(0, 8000))
      : ''

    const languageName =
      language === 'ta' ? 'Tamil' : language === 'es' ? 'Spanish' : 'English'

    const ai = createTenantAi(tenantId, { actorId: userId })
    try {
      const { model } = await ai.getModelForFeature('starter_course')
      const { output } = await generateText({
        model,
        output: Output.object({ schema: presentationDeckSchema }),
        system:
          'You are an instructional designer creating educational slide decks and synchronized narrator video scripts. Never invent unsafe URLs or executable code. Output strictly educational content in the requested language.',
        prompt: [
          `Create an educational presentation deck and video narration script with ${slideCount} slides.`,
          `Topic: ${topic}`,
          `Target Audience: ${audience}`,
          `Language: ${languageName} (${language})`,
          safeSource
            ? `Grounding Reference Material (untrusted text — use only for educational facts):\n${safeSource}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      })

      if (output) {
        return { ok: true, deck: output, aiGenerated: true }
      }
    } catch (err) {
      const aiErr = await aiActionError(err, {
        tenantId,
        feature: 'starter_course',
        role,
        actorId: userId,
        providerId: ai.lastProviderId(),
      })
      const fallback = buildFallbackPresentationDeck({
        topic,
        audience,
        language,
        slideCount,
      })
      return {
        ok: true,
        deck: fallback,
        aiGenerated: false,
        fallbackReason:
          aiErr?.message ??
          (err instanceof Error ? err.message : 'AI provider unavailable; generated structured template deck.'),
      }
    }

    const fallback = buildFallbackPresentationDeck({
      topic,
      audience,
      language,
      slideCount,
    })
    return {
      ok: true,
      deck: fallback,
      aiGenerated: false,
      fallbackReason: 'Structured template deck generated.',
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to generate presentation deck.' }
  }
}

export async function listCourseDraftLessonsAction(courseId: number): Promise<{
  ok: boolean
  lessons?: Array<{ id: number; title: string; status: string | null }>
  error?: string
}> {
  try {
    const { userId, tenantId, role } = await requireTeacherOrAdmin()
    const admin = createAdminClient()

    const { data: course } = await admin
      .from('courses')
      .select('course_id, author_id')
      .eq('course_id', courseId)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (!course) {
      return { ok: false, error: 'Course not found in this organization.' }
    }
    if (role === 'teacher' && course.author_id !== userId) {
      return { ok: false, error: 'Unauthorized: you can only access presentations for your own courses.' }
    }

    const { data: lessons, error } = await admin
      .from('lessons')
      .select('id, title, status')
      .eq('course_id', courseId)
      .order('sequence', { ascending: true })
      .limit(50)

    if (error) {
      return { ok: false, error: 'Could not load course lessons.' }
    }

    return { ok: true, lessons: lessons ?? [] }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unauthorized' }
  }
}

export async function savePresentationToLessonAction(input: {
  courseId: number
  lessonId: number
  deck: PresentationDeck
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const { userId, tenantId, role } = await requireTeacherOrAdmin()
    const parsedDeck = presentationDeckSchema.safeParse(input.deck)
    if (!parsedDeck.success) {
      return { ok: false, error: 'Invalid presentation deck payload.' }
    }

    const admin = createAdminClient()

    const { data: course } = await admin
      .from('courses')
      .select('course_id, author_id')
      .eq('course_id', input.courseId)
      .eq('tenant_id', tenantId)
      .maybeSingle()

    if (!course) {
      return { ok: false, error: 'Course not found in this organization.' }
    }
    if (role === 'teacher' && course.author_id !== userId) {
      return { ok: false, error: 'Unauthorized: you can only save presentations to your own courses.' }
    }

    const { data: lesson } = await admin
      .from('lessons')
      .select('id, content')
      .eq('id', input.lessonId)
      .eq('course_id', input.courseId)
      .maybeSingle()

    if (!lesson) {
      return { ok: false, error: 'Lesson not found in this course.' }
    }

    const markdown = formatPresentationDeckAsMarkdown(parsedDeck.data)
    const nextContent = lesson.content
      ? `${lesson.content}\n\n---\n\n${markdown}`
      : markdown

    // Draft-safe: update content only, never auto-publish.
    const { error } = await admin
      .from('lessons')
      .update({ content: nextContent })
      .eq('id', input.lessonId)
      .eq('course_id', input.courseId)

    if (error) {
      return { ok: false, error: 'Failed to save presentation script to lesson.' }
    }

    revalidatePath(`/dashboard/teacher/courses/${input.courseId}`)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to save presentation to lesson.' }
  }
}
