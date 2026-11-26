import crypto from 'node:crypto'

export interface KnowledgeChunk {
  chunkIndex: number
  sectionTitle: string | null
  chunkText: string
  contentHash: string
  tokenCount: number
}

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

export function normalizeCourseText(raw: string): string {
  return raw.replace(CONTROL_CHARS_RE, '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function computeKnowledgeHash(text: string): string {
  const canonical = normalizeCourseText(text).replace(/\s+/g, ' ').toLowerCase()
  return crypto.createHash('sha256').update(canonical).digest('hex')
}

export function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.ceil(words * 1.3))
}

/**
 * Splits normalized lesson/course content into bounded, overlapping chunks
 * while preserving section titles and deterministic content hashes.
 */
export function chunkKnowledgeText(params: {
  text: string
  sectionTitle?: string | null
  maxChars?: number
  overlapChars?: number
}): KnowledgeChunk[] {
  const normalized = normalizeCourseText(params.text)
  if (!normalized) return []

  const maxChars = Math.min(Math.max(params.maxChars ?? 800, 150), 2400)
  const overlapChars = Math.min(Math.max(params.overlapChars ?? 120, 0), Math.floor(maxChars / 2))
  const sectionTitle = params.sectionTitle?.trim() || null

  const chunks: KnowledgeChunk[] = []
  let start = 0
  let chunkIndex = 0

  while (start < normalized.length) {
    let end = Math.min(start + maxChars, normalized.length)
    if (end < normalized.length) {
      const lastBreak = normalized.lastIndexOf(' ', end)
      if (lastBreak > start + Math.floor(maxChars * 0.5)) {
        end = lastBreak
      }
    }

    const slice = normalized.slice(start, end).trim()
    if (slice.length > 0) {
      chunks.push({
        chunkIndex,
        sectionTitle,
        chunkText: slice,
        contentHash: computeKnowledgeHash(slice),
        tokenCount: estimateTokenCount(slice),
      })
      chunkIndex++
    }

    if (end >= normalized.length) break
    start = Math.max(end - overlapChars, start + 1)
  }

  return chunks
}
