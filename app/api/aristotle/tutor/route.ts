import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getApiAuthContext } from '@/lib/supabase/api-auth'
import { AI_CHAT_TURNS_PER_MINUTE, aiChatLimiter } from '@/lib/rate-limit'
import { aiChatRateLimitedResponse } from '@/lib/ai/chat-usage'
import {
  ARISTOTLE_GUIDED_ACTIONS,
  ARISTOTLE_MODES,
  authorizeAristotleMode,
  buildModePromptDirective,
  isAristotleOfflineSimulationEnabled,
} from '@/lib/ai/aristotle-modes'
import { executeGuardedTutorTurn } from '@/lib/ai/rag/aristotle-rag-bridge'
import {
  DeterministicTestTutorAdapter,
  FailClosedUnconfiguredAdapter,
  type TutorModelAdapter,
} from '@/lib/ai/rag/provider-adapter'
import { TenantAiTutorAdapter } from '@/lib/ai/rag/tenant-tutor-adapter'
import { createTenantAi } from '@/lib/ai/tenant-ai'
import { sanitizeRetrievedChunkText, type VerifiedCitationChunk } from '@/lib/ai/rag/security'
import type { RetrievalResult } from '@/lib/ai/rag/retrieval'
import {
  evaluateAiGovernancePolicy,
  recordGovernanceAuditEvent,
} from '@/lib/ai/governance/policy-engine'

const tutorRequestSchema = z.object({
  courseId: z.coerce.number().int().positive(),
  query: z.string().trim().min(1).max(2000),
  mode: z.enum(ARISTOTLE_MODES).default('tutor_assistance'),
  guidedAction: z.enum(ARISTOTLE_GUIDED_ACTIONS).optional(),
  hintLevel: z.number().int().min(1).max(3).optional(),
  locale: z.string().trim().max(10).optional(),
  contextPage: z.string().trim().max(300).optional().nullable(),
  sessionId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
})

export async function POST(req: Request) {
  const auth = await getApiAuthContext(req)
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { supabase, user, tenantId } = auth

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const parsed = tutorRequestSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid tutor request', details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    )
  }

  try {
    await aiChatLimiter.check(AI_CHAT_TURNS_PER_MINUTE, user.id)
  } catch {
    return aiChatRateLimitedResponse()
  }

  const { courseId, query, mode, guidedAction, hintLevel, locale, contextPage, sessionId, idempotencyKey } =
    parsed.data

  const modeAuth = await authorizeAristotleMode({
    supabase,
    tenantId,
    userId: user.id,
    courseId,
    mode,
    query,
    contextPage,
  })

  if (!modeAuth.allowed) {
    return NextResponse.json(
      {
        status: 'UNAUTHORIZED',
        error: modeAuth.reason ?? 'Unauthorized for this tutor mode',
      },
      { status: 403 }
    )
  }

  const isSimulated = isAristotleOfflineSimulationEnabled()

  // Fetch per-course Aristotle configuration
  const { data: tutorConfig } = await supabase
    .from('course_ai_tutors')
    .select('enabled, persona, teaching_approach, boundaries, model_config')
    .eq('course_id', courseId)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (tutorConfig && tutorConfig.enabled === false) {
    return NextResponse.json(
      { status: 'DISABLED', error: 'AI Tutor is disabled for this course.' },
      { status: 403 }
    )
  }
  if (!isSimulated && !tutorConfig?.enabled) {
    return NextResponse.json(
      { status: 'DISABLED', error: 'AI Tutor is not enabled for this course.' },
      { status: 404 }
    )
  }

  let adapter: TutorModelAdapter
  if (isSimulated) {
    adapter = new DeterministicTestTutorAdapter()
  } else {
    try {
      const modelCfg = (tutorConfig?.model_config ?? null) as { provider?: string; model?: string } | null
      const ai = createTenantAi(tenantId, { actorId: user.id })
      const resolved = await ai.getModelForFeature('aristotle', {
        courseId,
        courseTutor: modelCfg
          ? { provider: modelCfg.provider ?? null, model: modelCfg.model ?? null }
          : undefined,
      })
      adapter = new TenantAiTutorAdapter(resolved.providerId, resolved.modelId, resolved.model)
    } catch {
      adapter = new FailClosedUnconfiguredAdapter()
    }
  }

  const governance = await evaluateAiGovernancePolicy({
    supabase,
    tenantId,
    courseId,
    mode,
    providerId: adapter.providerId,
    modelId: adapter.modelId,
  })

  if (!governance.allowed) {
    await recordGovernanceAuditEvent(supabase, {
      tenantId,
      actorId: user.id,
      actorRole: 'student',
      action: 'access_denied',
      targetResource: `course:${courseId}:mode:${mode}`,
      afterState: { reason: governance.reason },
      outcome: 'denied',
    })
    return NextResponse.json(
      {
        status: 'UNAUTHORIZED',
        error: governance.reason ?? 'AI tutor is disabled by institution policy.',
        isSimulated,
      },
      { status: 403 }
    )
  }

  // Grounding fallback: load authorized published current-lesson content if on a lesson page
  const fallbackChunks: VerifiedCitationChunk[] = []
  const fallbackCitations: RetrievalResult['citations'] = []
  const lessonMatch = contextPage?.match(/\/lessons\/(\d+)/)
  if (lessonMatch) {
    const lessonId = Number(lessonMatch[1])
    if (Number.isInteger(lessonId) && lessonId > 0) {
      const { data: lesson } = await supabase
        .from('lessons')
        .select('id, title, description, content, sequence')
        .eq('id', lessonId)
        .eq('course_id', courseId)
        .eq('tenant_id', tenantId)
        .eq('status', 'published')
        .maybeSingle()

      if (lesson) {
        const rawText = [
          `Lesson ${lesson.sequence}: ${lesson.title}`,
          lesson.description || '',
          typeof lesson.content === 'string' ? lesson.content : '',
        ]
          .filter(Boolean)
          .join('\n\n')
          .slice(0, 6000)

        const sanitized = sanitizeRetrievedChunkText(rawText)
        if (sanitized) {
          const href = `/dashboard/student/courses/${courseId}/lessons/${lesson.id}`
          fallbackChunks.push({
            chunkId: `lesson-${lesson.id}`,
            documentId: `lesson-${lesson.id}`,
            courseId,
            lessonId: lesson.id,
            sourceType: 'lesson',
            sourceId: String(lesson.id),
            sourceVersion: 1,
            sectionTitle: `Lesson ${lesson.sequence}`,
            documentTitle: lesson.title,
            chunkText: sanitized,
            hybridScore: 1,
          })
          fallbackCitations.push({
            chunkId: `lesson-${lesson.id}`,
            documentId: `lesson-${lesson.id}`,
            courseId,
            lessonId: lesson.id,
            sourceType: 'lesson',
            sourceId: String(lesson.id),
            sourceVersion: 1,
            sectionTitle: `Lesson ${lesson.sequence}`,
            documentTitle: lesson.title,
            href,
          })
        }
      }
    }
  }

  const teacherDirectives = [
    tutorConfig?.persona ? `Persona: ${tutorConfig.persona}` : '',
    tutorConfig?.teaching_approach ? `Teaching approach: ${tutorConfig.teaching_approach}` : '',
    tutorConfig?.boundaries ? `Boundaries: ${tutorConfig.boundaries}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const systemPrompt = [
    'You are Aristotle, the MAKT course tutor.',
    teacherDirectives,
    buildModePromptDirective({ mode, guidedAction, hintLevel, locale }),
    modeAuth.sanitizedContextNote ?? '',
  ]
    .filter(Boolean)
    .join('\n')

  try {
    const result = await executeGuardedTutorTurn({
      supabase,
      tenantId,
      userId: user.id,
      userRole: 'student',
      courseId,
      query,
      systemPrompt,
      idempotencyKey:
        idempotencyKey ?? `aristotle:${user.id}:${courseId}:${Date.now()}`,
      adapter,
      fallbackChunks,
      fallbackCitations,
    })

    if (result.status === 'UNAUTHORIZED') {
      return NextResponse.json(
        { status: 'UNAUTHORIZED', error: 'Course access required' },
        { status: 403 }
      )
    }

    if (result.status === 'BUDGET_EXCEEDED') {
      return NextResponse.json(
        {
          status: 'BUDGET_EXCEEDED',
          budgetReason: result.budgetReason ?? 'AI budget limit reached',
          isSimulated,
        },
        { status: 429 }
      )
    }

    // Persist conversation turns in aristotle_sessions & aristotle_messages (best-effort, owner-scoped)
    let activeSessionId = sessionId ?? null
    try {
      if (activeSessionId) {
        const { data: owned } = await supabase
          .from('aristotle_sessions')
          .select('session_id')
          .eq('session_id', activeSessionId)
          .eq('user_id', user.id)
          .eq('tenant_id', tenantId)
          .eq('course_id', courseId)
          .maybeSingle()
        if (!owned) activeSessionId = null
      }

      if (!activeSessionId) {
        const { data: created } = await supabase
          .from('aristotle_sessions')
          .insert({
            course_id: courseId,
            user_id: user.id,
            tenant_id: tenantId,
            summary: query.slice(0, 80),
          })
          .select('session_id')
          .single()
        activeSessionId = created?.session_id ?? null
      }

      if (activeSessionId && result.text) {
        await supabase.from('aristotle_messages').insert([
          {
            session_id: activeSessionId,
            role: 'user',
            content: query,
            context_page: contextPage ?? null,
          },
          {
            session_id: activeSessionId,
            role: 'assistant',
            content: result.text,
            context_page: contextPage ?? null,
          },
        ])
      }
    } catch {
      // Do not fail tutor response if history table write is unavailable in minimal mocks
    }

    const citations = result.citations ?? []
    const retrievalStatus =
      citations.length === 0 && mode !== 'course_discovery'
        ? 'INSUFFICIENT_EVIDENCE'
        : 'FOUND'

    return NextResponse.json({
      status: result.status,
      retrievalStatus,
      text: result.text ?? '',
      citations,
      sessionId: activeSessionId,
      isSimulated,
      mode,
      guidedAction: guidedAction ?? null,
      hintLevel: hintLevel ?? 1,
    })
  } catch (err) {
    console.error('[aristotle/tutor] error:', err)
    const message = err instanceof Error ? err.message : 'Tutor execution failed'
    const isUnconfigured =
      message.includes('fail-closed') ||
      message.includes('No AI provider') ||
      message.includes('no_key')
    return NextResponse.json(
      {
        status: 'ERROR',
        error: isUnconfigured
          ? 'No AI provider is configured for this school.'
          : 'Unable to process tutor request.',
        isSimulated,
      },
      { status: isUnconfigured ? 503 : 500 }
    )
  }
}
