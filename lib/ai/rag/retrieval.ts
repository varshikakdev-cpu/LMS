import type { SupabaseClient } from '@supabase/supabase-js'
import { hasCourseAccess } from '@/lib/services/course-access'
import {
  DeterministicLocalEmbeddingAdapter,
  toPgVectorLiteral,
  type EmbeddingAdapter,
} from './embeddings'
import {
  isSafeCitationUrl,
  sanitizeRetrievedChunkText,
  type VerifiedCitationChunk,
} from './security'

export type RetrievalStatus =
  | 'FOUND'
  | 'INSUFFICIENT_EVIDENCE'
  | 'UNAUTHORIZED'
  | 'SOURCE_UNAVAILABLE'
  | 'INDEX_PENDING'

export interface RetrievalResult {
  status: RetrievalStatus
  chunks: VerifiedCitationChunk[]
  citations: Array<{
    chunkId: string
    documentId: string
    courseId: number
    lessonId: number | null
    sourceType: string
    sourceId: string
    sourceVersion: number
    sectionTitle: string | null
    documentTitle: string
    href: string
  }>
}

/**
 * Enforces user -> tenant/course authorization -> PostgreSQL RLS + pgvector
 * hybrid search -> citation provenance validation.
 */
export async function retrieveCourseKnowledge(params: {
  supabase: SupabaseClient
  tenantId: string
  userId: string
  userRole: string | null
  courseId: number
  query: string
  limit?: number
  adapter?: EmbeddingAdapter
}): Promise<RetrievalResult> {
  const { supabase, tenantId, userId, userRole, courseId, query } = params
  const limit = Math.min(Math.max(params.limit ?? 6, 1), 15)

  if (!userId || !tenantId || !userRole) {
    return { status: 'UNAUTHORIZED', chunks: [], citations: [] }
  }

  const isStaff = userRole === 'teacher' || userRole === 'admin'
  if (!isStaff && !(await hasCourseAccess(supabase, userId, courseId))) {
    return { status: 'UNAUTHORIZED', chunks: [], citations: [] }
  }

  const trimmedQuery = query.trim().slice(0, 500)
  if (!trimmedQuery) {
    return { status: 'INSUFFICIENT_EVIDENCE', chunks: [], citations: [] }
  }

  const adapter = params.adapter ?? new DeterministicLocalEmbeddingAdapter()
  const embedding = await adapter.embed(trimmedQuery)
  const vectorLiteral = toPgVectorLiteral(embedding)

  const { data, error } = await supabase.rpc('rag_hybrid_search', {
    _tenant_id: tenantId,
    _course_id: courseId,
    _query_text: trimmedQuery,
    _query_embedding: vectorLiteral,
    _limit: limit,
  })

  if (error) {
    if (error.message?.includes('course_entitlement_required') || error.message?.includes('cross_tenant')) {
      return { status: 'UNAUTHORIZED', chunks: [], citations: [] }
    }
    return { status: 'SOURCE_UNAVAILABLE', chunks: [], citations: [] }
  }

  const rows = (data ?? []) as Array<{
    chunk_id: string
    document_id: string
    course_id: number
    lesson_id: number | null
    source_type: 'lesson' | 'course_overview' | 'instructor_material'
    source_id: string
    source_version: number
    section_title: string | null
    chunk_text: string
    document_title: string
    hybrid_score: number
  }>

  if (rows.length === 0) {
    const { data: pendingDocs } = await supabase
      .from('rag_knowledge_documents')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('course_id', courseId)
      .eq('index_status', 'pending')
      .limit(1)
    if (pendingDocs && pendingDocs.length > 0) {
      return { status: 'INDEX_PENDING', chunks: [], citations: [] }
    }
    return { status: 'INSUFFICIENT_EVIDENCE', chunks: [], citations: [] }
  }

  const chunks: VerifiedCitationChunk[] = rows.map((r) => ({
    chunkId: r.chunk_id,
    documentId: r.document_id,
    courseId: r.course_id,
    lessonId: r.lesson_id,
    sourceType: r.source_type,
    sourceId: r.source_id,
    sourceVersion: r.source_version,
    sectionTitle: r.section_title,
    documentTitle: r.document_title,
    chunkText: sanitizeRetrievedChunkText(r.chunk_text),
    hybridScore: r.hybrid_score,
  }))

  const citations = chunks
    .map((c) => {
      const href = c.lessonId
        ? `/dashboard/student/courses/${c.courseId}/lessons/${c.lessonId}`
        : `/dashboard/student/courses/${c.courseId}`
      return {
        chunkId: c.chunkId,
        documentId: c.documentId,
        courseId: c.courseId,
        lessonId: c.lessonId,
        sourceType: c.sourceType,
        sourceId: c.sourceId,
        sourceVersion: c.sourceVersion,
        sectionTitle: c.sectionTitle,
        documentTitle: c.documentTitle,
        href,
      }
    })
    .filter((cit) => isSafeCitationUrl(cit.href))

  return { status: 'FOUND', chunks, citations }
}
