'use server'

import { generateImage } from 'ai'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { withTenantAi } from '@/lib/ai/with-tenant-ai'
import {
  ALLOWED_IMAGE_TYPES,
  IMAGE_COOLDOWN_SECONDS,
  MAX_IMAGE_BYTES,
  MAX_PROMPT_CHARS,
  imageDailyCap,
  imageGenerationOptions,
} from '@/lib/ai/image-request'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'

const promptSchema = z.string().trim().min(2, 'Enter a short image description').max(MAX_PROMPT_CHARS)

export type GenerateAiImageResult =
  | { success: true; url: string }
  | { success: false; error: string }

/**
 * Generate an image with the organization's configured `image_generation` AI
 * provider, upload it to `course-images`, and return its public URL.
 */
export async function generateAiImageAction(rawPrompt: string): Promise<GenerateAiImageResult> {
  const parsed = promptSchema.safeParse(rawPrompt)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || 'Invalid prompt' }
  }

  const [role, tenantId, userId] = await Promise.all([
    getUserRole(),
    getCurrentTenantId(),
    getCurrentUserId(),
  ])

  if (!userId || !tenantId || (role !== 'teacher' && role !== 'admin')) {
    return { success: false, error: 'Unauthorized' }
  }

  const admin = createAdminClient()

  try {
    const res = await withTenantAi(
      { tenantId, feature: 'image_generation', canConfigure: role === 'admin', actorId: userId },
      async (ai) => {
        const { model, providerId, modelId } = await ai.getImageModel()

        const { data: reserved, error: reserveError } = await admin.rpc('reserve_ai_image_generation', {
          _tenant_id: tenantId,
          _user_id: userId,
          _daily_cap: imageDailyCap(),
          _cooldown_seconds: IMAGE_COOLDOWN_SECONDS,
        })

        if (reserveError) {
          return Response.json({ ok: false, error: 'Image usage service is temporarily unavailable.' }, { status: 503 })
        }
        const quota = reserved as { allowed?: boolean; reason?: string } | null
        if (!quota?.allowed) {
          return Response.json(
            {
              ok: false,
              error:
                quota?.reason === 'cooldown'
                  ? 'Please wait a few seconds before generating another image.'
                  : 'Daily AI image generation limit reached.',
            },
            { status: 429 },
          )
        }

        const giveSlotBack = async () => {
          try {
            await admin.rpc('release_ai_image_generation', { _tenant_id: tenantId, _user_id: userId })
          } catch {
            /* best effort */
          }
        }

        try {
          const { image } = await generateImage({
            model,
            prompt: parsed.data,
            maxRetries: 1,
            abortSignal: AbortSignal.timeout(90_000),
            ...imageGenerationOptions(providerId, modelId),
          })

          const bytes = image.uint8Array
          if (bytes.byteLength > MAX_IMAGE_BYTES) {
            await giveSlotBack()
            return Response.json({ ok: false, error: 'Generated image exceeded size limit.' }, { status: 413 })
          }

          const mediaType = image.mediaType
          if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(mediaType)) {
            await giveSlotBack()
            return Response.json({ ok: false, error: `Unsupported image type: ${mediaType}` }, { status: 422 })
          }

          const ext = mediaType === 'image/jpeg' ? 'jpg' : mediaType === 'image/webp' ? 'webp' : 'png'
          const filePath = `${tenantId}/ai-${Date.now()}.${ext}`
          const { saveLocalFile } = await import('@/lib/storage/local-storage')
          const localUrl = await saveLocalFile('course-images', filePath, Buffer.from(bytes))
          try {
            await admin.from('tenant_assets').insert({
              tenant_id: tenantId,
              bucket: 'course-images',
              path: filePath,
              name: parsed.data.slice(0, 80),
              mime_type: mediaType,
              size_bytes: bytes.byteLength,
              kind: 'image',
              source: 'ai_generated',
              uploaded_by: userId,
            })
          } catch {
            /* best effort so asset generation still succeeds */
          }
          return Response.json({ ok: true, url: localUrl })
        } catch (err) {
          await giveSlotBack()
          return Response.json(
            {
              ok: false,
              error: err instanceof Error ? err.message : 'AI image generation failed.',
            },
            { status: 500 },
          )
        }
      },
    )

    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      url?: string
      error?: string | { code?: string }
    }

    if (body.ok && body.url) {
      return { success: true, url: body.url }
    }

    if (typeof body.error === 'string') {
      return { success: false, error: body.error }
    }

    const code = body.error?.code
    if (code === 'not_configured') {
      return {
        success: false,
        error: 'No Image generation model configured. Go to Settings → AI → Advanced → Image generation.',
      }
    }
    if (code === 'key_invalid') {
      return { success: false, error: 'Your AI provider key is invalid. Check Settings → AI.' }
    }
    return { success: false, error: 'Configure Image generation in Settings → AI first.' }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'AI image generation failed.',
    }
  }
}
