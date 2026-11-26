import { AiNotConfiguredError } from '@/lib/ai/errors'
import { buildGroundedContextBlock, type VerifiedCitationChunk } from './security'

export interface TutorModelRequest {
  systemPrompt: string
  userQuery: string
  chunks: VerifiedCitationChunk[]
  signal?: AbortSignal
}

export interface TutorModelResponse {
  text: string
  providerId: string
  modelId: string
  inputTokens: number
  outputTokens: number
  isFixtureAdapter: boolean
}

export interface TutorModelAdapter {
  readonly providerId: string
  readonly modelId: string
  readonly isConfigured: boolean
  generateGroundedReply(req: TutorModelRequest): Promise<TutorModelResponse>
}

/**
 * Default fail-closed adapter when a tenant has no authorized BYOK provider
 * configured. Never falls back to a platform-paid key.
 */
export class FailClosedUnconfiguredAdapter implements TutorModelAdapter {
  readonly providerId = 'unconfigured'
  readonly modelId = 'none'
  readonly isConfigured = false

  async generateGroundedReply(_req: TutorModelRequest): Promise<TutorModelResponse> {
    throw new AiNotConfiguredError('no_key')
  }
}

/**
 * Zero-cost deterministic test adapter for offline M6.3 integration testing.
 * Returns grounded fixture output citing only verified chunks without calling
 * any live/paid model API.
 */
export class DeterministicTestTutorAdapter implements TutorModelAdapter {
  readonly providerId = 'test-fixture'
  readonly modelId = 'gpt-4o-mini'
  readonly isConfigured = true

  async generateGroundedReply(req: TutorModelRequest): Promise<TutorModelResponse> {
    if (req.signal?.aborted) {
      throw new Error('Request cancelled')
    }
    if (req.chunks.length === 0) {
      return {
        text: 'INSUFFICIENT_EVIDENCE: No authorized published course content matched your question.',
        providerId: this.providerId,
        modelId: this.modelId,
        inputTokens: Math.ceil(req.userQuery.length / 4) + 20,
        outputTokens: 16,
        isFixtureAdapter: true,
      }
    }

    const contextBlock = buildGroundedContextBlock(req.chunks)
    const citations = req.chunks
      .map((c) => (c.lessonId ? `[Lesson ${c.lessonId}]` : `[${c.documentTitle}]`))
      .filter((v, i, a) => a.indexOf(v) === i)
      .join(' ')

    const reply = `Based on the course material ${citations}: ${req.chunks[0].chunkText.slice(0, 140)}`
    return {
      text: reply,
      providerId: this.providerId,
      modelId: this.modelId,
      inputTokens: Math.ceil((req.systemPrompt.length + contextBlock.length + req.userQuery.length) / 4),
      outputTokens: Math.ceil(reply.length / 4),
      isFixtureAdapter: true,
    }
  }
}
