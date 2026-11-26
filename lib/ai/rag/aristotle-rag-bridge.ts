import type { SupabaseClient } from '@supabase/supabase-js'
import { retrieveCourseKnowledge, type RetrievalResult } from './retrieval'
import { buildGroundedContextBlock } from './security'
import {
  estimateMicroUsdCost,
  releaseAiBudget,
  reserveAiBudget,
  settleAiBudget,
} from '@/lib/ai/budget/budget-engine'
import {
  FailClosedUnconfiguredAdapter,
  type TutorModelAdapter,
} from './provider-adapter'

/**
 * Disabled-by-default feature flag for M6.3 RAG integration into Aristotle.
 * M6.4 activates the full conversational Tutor UX after sponsor approval.
 */
export function isAristotleRagEnabled(): boolean {
  return process.env.MAKT_ARISTOTLE_RAG_ENABLED === 'true'
}

export async function prepareAristotleGroundedContext(params: {
  supabase: SupabaseClient
  tenantId: string
  userId: string
  userRole: string | null
  courseId: number
  query: string
}): Promise<{ retrieval: RetrievalResult; contextBlock: string }> {
  const retrieval = await retrieveCourseKnowledge({
    supabase: params.supabase,
    tenantId: params.tenantId,
    userId: params.userId,
    userRole: params.userRole,
    courseId: params.courseId,
    query: params.query,
  })
  const contextBlock =
    retrieval.status === 'FOUND' ? buildGroundedContextBlock(retrieval.chunks) : ''
  return { retrieval, contextBlock }
}

/**
 * Executes a full guarded RAG + atomic USD budget turn using an explicit
 * `TutorModelAdapter` (defaults to fail-closed when unconfigured).
 */
export async function executeGuardedTutorTurn(params: {
  supabase: SupabaseClient
  tenantId: string
  userId: string
  userRole: string | null
  courseId: number
  query: string
  systemPrompt: string
  idempotencyKey: string
  adapter?: TutorModelAdapter
}): Promise<{
  status: 'OK' | 'BUDGET_EXCEEDED' | 'UNAUTHORIZED' | 'INSUFFICIENT_EVIDENCE'
  text?: string
  citations?: RetrievalResult['citations']
  budgetReason?: string
}> {
  const { retrieval, contextBlock } = await prepareAristotleGroundedContext(params)
  if (retrieval.status === 'UNAUTHORIZED') {
    return { status: 'UNAUTHORIZED' }
  }

  const adapter = params.adapter ?? new FailClosedUnconfiguredAdapter()
  const estimatedMicroUsd = estimateMicroUsdCost(adapter.modelId, {
    inputTokens: Math.ceil((params.systemPrompt.length + contextBlock.length + params.query.length) / 4) + 100,
    outputTokens: 300,
  })

  const reservation = await reserveAiBudget(params.supabase, {
    tenantId: params.tenantId,
    userId: params.userId,
    providerId: adapter.providerId,
    modelId: adapter.modelId,
    feature: 'aristotle',
    idempotencyKey: params.idempotencyKey,
    estimatedMicroUsd,
  })

  if (!reservation.allowed || !reservation.reservationId) {
    return { status: 'BUDGET_EXCEEDED', budgetReason: reservation.reason }
  }

  let settled = false
  try {
    const reply = await adapter.generateGroundedReply({
      systemPrompt: params.systemPrompt,
      userQuery: params.query,
      chunks: retrieval.chunks,
    })
    const actualMicroUsd = estimateMicroUsdCost(reply.modelId, {
      inputTokens: reply.inputTokens,
      outputTokens: reply.outputTokens,
    })
    await settleAiBudget(params.supabase, {
      tenantId: params.tenantId,
      reservationId: reservation.reservationId,
      actualMicroUsd,
    })
    settled = true

    if (retrieval.status !== 'FOUND') {
      return {
        status: 'INSUFFICIENT_EVIDENCE',
        text: reply.text,
        citations: [],
      }
    }

    return {
      status: 'OK',
      text: reply.text,
      citations: retrieval.citations,
    }
  } finally {
    if (!settled) {
      await releaseAiBudget(params.supabase, {
        tenantId: params.tenantId,
        reservationId: reservation.reservationId,
        reason: 'error_or_cancelled',
      })
    }
  }
}
