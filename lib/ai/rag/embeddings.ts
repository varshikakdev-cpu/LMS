import crypto from 'node:crypto'

export const EMBEDDING_DIMENSIONS = 384
export const LOCAL_EMBEDDING_MODEL_ID = 'local-deterministic-384'

export interface EmbeddingAdapter {
  readonly modelId: string
  readonly dimensions: number
  embed(text: string): Promise<number[]>
}

/**
 * Deterministic zero-cost 384-dimensional local embedding adapter for
 * nonproduction indexing and hybrid retrieval tests. Never calls a paid API.
 */
export class DeterministicLocalEmbeddingAdapter implements EmbeddingAdapter {
  readonly modelId = LOCAL_EMBEDDING_MODEL_ID
  readonly dimensions = EMBEDDING_DIMENSIONS

  async embed(text: string): Promise<number[]> {
    const vec = new Array<number>(this.dimensions).fill(0)
    const normalized = text.toLowerCase().replace(/[^a-z0-9\u0b80-\u0bff\s]/g, ' ').trim()
    const tokens = normalized.split(/\s+/).filter(Boolean)

    if (tokens.length === 0) {
      vec[0] = 1
      return vec
    }

    for (const token of tokens) {
      const digest = crypto.createHash('sha256').update(token).digest()
      for (let i = 0; i < 4; i++) {
        const idx = digest.readUInt16BE(i * 2) % this.dimensions
        const sign = (digest[8 + i] & 1) === 0 ? 1 : -1
        vec[idx] += sign
      }
    }

    let norm = 0
    for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i]
    norm = Math.sqrt(norm) || 1
    for (let i = 0; i < vec.length; i++) vec[i] = Number((vec[i] / norm).toFixed(6))
    return vec
  }
}

export function toPgVectorLiteral(vec: number[]): string {
  if (vec.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Expected ${EMBEDDING_DIMENSIONS}-d embedding, got ${vec.length}`)
  }
  return `[${vec.map((v) => (Number.isFinite(v) ? v : 0)).join(',')}]`
}
