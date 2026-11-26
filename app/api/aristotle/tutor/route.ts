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
} from '@/lib/ai/rag/provider-adapter'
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

  const { courseId, query, mode, guidedAction, hintLevel, locale, contextPage, idempotencyKey } =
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
  const adapter = isSimulated
    ? new DeterministicTestTutorAdapter()
    : new FailClosedUnconfiguredAdapter()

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

  const systemPrompt = [
    'You are Aristotle, the MAKT course tutor.',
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
      isSimulated,
      mode,
      guidedAction: guidedAction ?? null,
      hintLevel: hintLevel ?? 1,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tutor execution failed'
    const isUnconfigured = message.includes('fail-closed') || message.includes('No AI provider')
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
