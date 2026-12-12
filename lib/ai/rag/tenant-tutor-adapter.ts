import { generateText } from 'ai'
import { buildGroundedContextBlock } from './security'
import type { TutorModelAdapter, TutorModelRequest, TutorModelResponse } from './provider-adapter'

const TUTOR_TIMEOUT_MS = 30_000
const MAX_OUTPUT_TOKENS = 900

export class TenantAiTutorAdapter implements TutorModelAdapter {
  readonly providerId: string
  readonly modelId: string
  readonly isConfigured = true
  private readonly model: Parameters<typeof generateText>[0]['model']

  constructor(
    providerId: string,
    modelId: string,
    model: Parameters<typeof generateText>[0]['model'],
  ) {
    this.providerId = providerId
    this.modelId = modelId
    this.model = model
  }

  async generateGroundedReply(req: TutorModelRequest): Promise<TutorModelResponse> {
    const timeoutSignal = AbortSignal.timeout(TUTOR_TIMEOUT_MS)
    const combinedSignal = req.signal
      ? AbortSignal.any([req.signal, timeoutSignal])
      : timeoutSignal

    const groundedContext =
      req.chunks.length > 0
        ? `\n\n## Authorized Course Material\n${buildGroundedContextBlock(req.chunks)}`
        : '\n\n## Course Context\nNo specific lesson excerpt was matched; distinguish general educational guidance from course-specific facts and never invent course citations.'

    const { text, usage } = await generateText({
      model: this.model,
      system: `${req.systemPrompt}${groundedContext}`,
      prompt: req.userQuery,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      abortSignal: combinedSignal,
    })

    return {
      text: text.trim(),
      providerId: this.providerId,
      modelId: this.modelId,
      inputTokens: usage?.inputTokens ?? Math.ceil((req.systemPrompt.length + req.userQuery.length) / 4),
      outputTokens: usage?.outputTokens ?? Math.ceil(text.length / 4),
      isFixtureAdapter: false,
    }
  }
}
