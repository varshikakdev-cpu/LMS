import type { SupabaseClient } from '@supabase/supabase-js'
import { recordInstitutionAuditEvent } from '@/lib/institution/institution-service'
import { chunkKnowledgeText, computeKnowledgeHash } from './chunker'
import {
  DeterministicLocalEmbeddingAdapter,
  toPgVectorLiteral,
  type EmbeddingAdapter,
} from './embeddings'

export type RagOutboxEventType =
  | 'course_published'
  | 'lesson_updated'
  | 'course_unpublished'
  | 'source_deleted'
  | 'embedding_refresh_requested'

export async function enqueueRagIndexingEvent(
  adminClient: SupabaseClient,
  params: {
    tenantId: string
    courseId: number
    lessonId?: number | null
    eventType: RagOutboxEventType
    idempotencyKey: string
    payload?: Record<string, unknown>
  }
): Promise<{ enqueued: boolean; error?: string }> {
  const { error } = await adminClient.from('rag_indexing_outbox').insert({
    tenant_id: params.tenantId,
    course_id: params.courseId,
    lesson_id: params.lessonId ?? null,
    event_type: params.eventType,
    idempotency_key: params.idempotencyKey,
    payload: params.payload ?? {},
    status: 'pending',
  })

  if (error) {
    if (error.code === '23505') return { enqueued: false }
    return { enqueued: false, error: error.message }
  }
  return { enqueued: true }
}

/**
 * Indexes one approved published lesson into `rag_knowledge_documents` and
 * `rag_document_chunks`. Skips reindexing if `content_hash` is unchanged.
 */
export async function indexLessonContent(
  adminClient: SupabaseClient,
  params: {
    tenantId: string
    courseId: number
    lessonId: number
    title: string
    content: string
    publicationStatus: 'draft' | 'published' | 'unpublished'
    adapter?: EmbeddingAdapter
  }
): Promise<{ status: 'indexed' | 'skipped_unchanged' | 'revoked'; sourceVersion: number; chunkCount: number }> {
  if (params.publicationStatus !== 'published') {
    await revokeKnowledgeSource(adminClient, {
      tenantId: params.tenantId,
      courseId: params.courseId,
      sourceType: 'lesson',
      sourceId: String(params.lessonId),
      status: params.publicationStatus === 'draft' ? 'draft' : 'unpublished',
    })
    return { status: 'revoked', sourceVersion: 0, chunkCount: 0 }
  }

  const contentHash = computeKnowledgeHash(`${params.title}\n${params.content}`)
  const { data: existing } = await adminClient
    .from('rag_knowledge_documents')
    .select('id, source_version, content_hash, index_status, publication_status')
    .eq('tenant_id', params.tenantId)
    .eq('course_id', params.courseId)
    .eq('source_type', 'lesson')
    .eq('source_id', String(params.lessonId))
    .maybeSingle()

  if (
    existing &&
    existing.content_hash === contentHash &&
    existing.index_status === 'indexed' &&
    existing.publication_status === 'published'
  ) {
    return { status: 'skipped_unchanged', sourceVersion: existing.source_version, chunkCount: 0 }
  }

  const nextVersion = existing ? existing.source_version + 1 : 1
  const chunks = chunkKnowledgeText({ text: params.content, sectionTitle: params.title })
  const adapter = params.adapter ?? new DeterministicLocalEmbeddingAdapter()

  const { data: doc, error: docErr } = await adminClient
    .from('rag_knowledge_documents')
    .upsert(
      {
        tenant_id: params.tenantId,
        course_id: params.courseId,
        lesson_id: params.lessonId,
        source_type: 'lesson',
        source_id: String(params.lessonId),
        source_version: nextVersion,
        content_hash: contentHash,
        publication_status: 'published',
        index_status: 'pending',
        title: params.title,
        revoked_at: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenant_id,course_id,source_type,source_id' }
    )
    .select('id')
    .single()

  if (docErr || !doc) {
    throw new Error(docErr?.message ?? 'Failed to upsert rag_knowledge_documents')
  }

  if (chunks.length > 0) {
    const chunkRows = await Promise.all(
      chunks.map(async (c) => ({
        document_id: doc.id,
        tenant_id: params.tenantId,
        course_id: params.courseId,
        lesson_id: params.lessonId,
        chunk_index: c.chunkIndex,
        section_title: c.sectionTitle,
        chunk_text: c.chunkText,
        content_hash: c.contentHash,
        token_count: c.tokenCount,
        embedding: toPgVectorLiteral(await adapter.embed(c.chunkText)),
        embedding_model: adapter.modelId,
        embedding_version: 1,
        source_version: nextVersion,
      }))
    )

    const { error: chunkErr } = await adminClient.from('rag_document_chunks').insert(chunkRows)
    if (chunkErr) throw new Error(chunkErr.message)
  }

  await adminClient
    .from('rag_knowledge_documents')
    .update({ index_status: 'indexed', updated_at: new Date().toISOString() })
    .eq('id', doc.id)

  if (existing) {
    await adminClient
      .from('rag_document_chunks')
      .delete()
      .eq('document_id', doc.id)
      .lt('source_version', nextVersion)
  }

  return { status: 'indexed', sourceVersion: nextVersion, chunkCount: chunks.length }
}

export async function revokeKnowledgeSource(
  adminClient: SupabaseClient,
  params: {
    tenantId: string
    courseId: number
    sourceType?: 'lesson' | 'course_overview' | 'instructor_material'
    sourceId?: string
    status?: 'unpublished' | 'revoked' | 'draft'
  }
): Promise<void> {
  let query = adminClient
    .from('rag_knowledge_documents')
    .update({
      publication_status: params.status ?? 'revoked',
      index_status: 'revoked',
      revoked_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', params.tenantId)
    .eq('course_id', params.courseId)

  if (params.sourceType) query = query.eq('source_type', params.sourceType)
  if (params.sourceId) query = query.eq('source_id', params.sourceId)

  await query
}

/**
 * Processes pending/retryable jobs from `rag_indexing_outbox` with exponential
 * backoff and dead-letter transition after `max_attempts`.
 */
export async function processRagIndexingOutbox(
  adminClient: SupabaseClient,
  options?: { batchSize?: number; adapter?: EmbeddingAdapter }
): Promise<{ processed: number; failed: number; deadLettered: number }> {
  const batchSize = Math.min(Math.max(options?.batchSize ?? 10, 1), 50)
  const nowIso = new Date().toISOString()

  const { data: jobs } = await adminClient
    .from('rag_indexing_outbox')
    .select('*')
    .in('status', ['pending', 'failed'])
    .lte('next_attempt_at', nowIso)
    .order('created_at', { ascending: true })
    .limit(batchSize)

  let processed = 0
  let failed = 0
  let deadLettered = 0

  for (const job of jobs ?? []) {
    await adminClient
      .from('rag_indexing_outbox')
      .update({ status: 'processing', updated_at: new Date().toISOString() })
      .eq('id', job.id)

    try {
      if (job.event_type === 'course_unpublished' || job.event_type === 'source_deleted') {
        await revokeKnowledgeSource(adminClient, {
          tenantId: job.tenant_id,
          courseId: job.course_id,
          sourceType: job.lesson_id ? 'lesson' : undefined,
          sourceId: job.lesson_id ? String(job.lesson_id) : undefined,
          status: job.event_type === 'source_deleted' ? 'revoked' : 'unpublished',
        })
      } else if (job.lesson_id) {
        const { data: lesson } = await adminClient
          .from('lessons')
          .select('id, title, content, status, course_id')
          .eq('id', job.lesson_id)
          .eq('course_id', job.course_id)
          .maybeSingle()

        if (!lesson) {
          await revokeKnowledgeSource(adminClient, {
            tenantId: job.tenant_id,
            courseId: job.course_id,
            sourceType: 'lesson',
            sourceId: String(job.lesson_id),
            status: 'revoked',
          })
        } else {
          await indexLessonContent(adminClient, {
            tenantId: job.tenant_id,
            courseId: job.course_id,
            lessonId: lesson.id,
            title: lesson.title,
            content: lesson.content ?? '',
            publicationStatus: lesson.status === 'published' ? 'published' : 'unpublished',
            adapter: options?.adapter,
          })
        }
      }

      await adminClient
        .from('rag_indexing_outbox')
        .update({
          status: 'completed',
          processed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id)

      void recordInstitutionAuditEvent({
        tenantId: job.tenant_id,
        action: `rag.outbox.${job.event_type}`,
        resourceType: 'course',
        resourceId: String(job.course_id),
        details: { outbox_id: job.id, lesson_id: job.lesson_id },
      })

      processed++
    } catch (err) {
      const nextAttempts = (job.attempts ?? 0) + 1
      const isDead = nextAttempts >= (job.max_attempts ?? 5)
      const backoffSeconds = Math.min(60 * Math.pow(2, nextAttempts), 3600)
      await adminClient
        .from('rag_indexing_outbox')
        .update({
          status: isDead ? 'dead_letter' : 'failed',
          attempts: nextAttempts,
          last_error: err instanceof Error ? err.message : 'Indexing failed',
          next_attempt_at: new Date(Date.now() + backoffSeconds * 1000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id)

      if (isDead) deadLettered++
      else failed++
    }
  }

  return { processed, failed, deadLettered }
}
