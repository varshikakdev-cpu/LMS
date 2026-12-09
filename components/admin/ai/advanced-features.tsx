'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { IconChevronDown, IconLoader2, IconSparkles } from '@tabler/icons-react'

import { setAiDefault, setFeatureModel, type AiFeatureDTO, type AiProviderDTO } from '@/app/actions/admin/ai-settings'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

import { FeatureRow } from './feature-row'

const AREAS = ['student', 'teacher', 'admin'] as const

interface AdvancedFeaturesProps {
  features: AiFeatureDTO[]
  providers: AiProviderDTO[]
}

/** Per-feature model selection, grouped by who uses the feature. Collapsed by default (progressive disclosure). */
export function AdvancedFeatures({ features, providers }: AdvancedFeaturesProps) {
  const t = useTranslations('aiSettings')
  const router = useRouter()
  const [isAutoAssigning, startTransition] = useTransition()
  // Open straight away when something is already customised, so existing choices are never hidden.
  const [open, setOpen] = useState(() => features.some((f) => f.mapping))

  const connected = providers.filter((p) => p.connected && p.status !== 'disabled')

  function pickModel(
    providerId: AiProviderDTO['provider'],
    predicate: (m: NonNullable<AiProviderDTO['models']>[number]) => boolean,
    fallbackId?: string,
  ): string | null {
    const prov = connected.find((p) => p.provider === providerId)
    const models = prov?.models ?? []
    if (models.length === 0) return null
    const found = models.find(predicate)
    return found?.id ?? (fallbackId && models.some((m) => m.id === fallbackId) ? fallbackId : models[0]?.id ?? null)
  }

  function handleAutoAssign() {
    if (connected.length === 0 || isAutoAssigning) return
    startTransition(async () => {
      let configuredCount = 0

      // 1. Default model: prefer Google Gemini Flash, then Groq, then OpenRouter
      const geminiDefault = pickModel('google', (m) => /gemini-flash-latest|gemini-2\.5-flash|gemini-2\.0-flash/i.test(m.id))
      const groqFast = pickModel('groq', (m) => /gpt-oss-120b|llama-3\.3-70b|qwen/i.test(m.id))
      const openRouterFree = pickModel('openrouter', (m) => m.id === 'openrouter/free' || m.id.endsWith(':free'))

      if (geminiDefault) {
        const res = await setAiDefault({ provider: 'google', model: geminiDefault })
        if (res.ok) configuredCount++
      } else if (groqFast) {
        const res = await setAiDefault({ provider: 'groq', model: groqFast })
        if (res.ok) configuredCount++
      } else if (openRouterFree) {
        const res = await setAiDefault({ provider: 'openrouter', model: openRouterFree })
        if (res.ok) configuredCount++
      }

      // 2. Speech to text -> Groq Whisper (or OpenAI / AssemblyAI)
      const groqStt = pickModel('groq', (m) => m.caps?.stt === true || /whisper/i.test(m.id))
      if (groqStt) {
        const res = await setFeatureModel({ feature: 'speech_stt', provider: 'groq', model: groqStt })
        if (res.ok) configuredCount++
      }

      // 3. Live voice conversation -> Google Gemini Realtime
      const geminiLive = pickModel('google', (m) => m.caps?.realtime === true || /native-audio|live/i.test(m.id))
      if (geminiLive) {
        const res = await setFeatureModel({ feature: 'voice_conversation', provider: 'google', model: geminiLive })
        if (res.ok) configuredCount++
      }

      // 4. Image generation -> Google Gemini Imagen / Image
      const geminiImage = pickModel('google', (m) => m.caps?.image === true || /imagen|image/i.test(m.id))
      if (geminiImage) {
        const res = await setFeatureModel({ feature: 'image_generation', provider: 'google', model: geminiImage })
        if (res.ok) configuredCount++
      }

      // 5. Fast course & question generation -> Groq (avoids 100s proxy timeouts)
      if (groqFast) {
        for (const f of ['starter_course', 'course_architect', 'question_generator'] as const) {
          const res = await setFeatureModel({ feature: f, provider: 'groq', model: groqFast })
          if (res.ok) configuredCount++
        }
      }

      if (configuredCount > 0) {
        toast.success(`Auto-assigned ${configuredCount} AI settings from your connected providers!`)
        setOpen(true)
        router.refresh()
      } else {
        toast.error('Connect at least one provider above first.')
      }
    })
  }

  return (
    <Card data-testid="ai-advanced">
      <CardHeader>
        <CardTitle>{t('advanced.title')}</CardTitle>
        <CardDescription>{t('advanced.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="ai-advanced-panel"
          >
            <IconChevronDown className={open ? 'rotate-180 transition-transform' : 'transition-transform'} aria-hidden />
            {open ? t('advanced.hide') : t('advanced.show')}
          </Button>
          {connected.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleAutoAssign}
              disabled={isAutoAssigning}
              className="gap-1.5"
              data-testid="ai-auto-assign-btn"
            >
              {isAutoAssigning ? (
                <IconLoader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <IconSparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
              )}
              {isAutoAssigning ? 'Assigning...' : 'Auto-assign connected APIs'}
            </Button>
          )}
        </div>

        {open && (
          <div id="ai-advanced-panel" className="space-y-6 pt-4">
            {AREAS.map((area) => {
              const rows = features.filter((f) => f.area === area)
              if (rows.length === 0) return null
              return (
                <section key={area} aria-labelledby={`ai-area-${area}`}>
                  <h3 id={`ai-area-${area}`} className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                    {t(`advanced.areas.${area}`)}
                  </h3>
                  <div className="divide-y">
                    {rows.map((feature) => (
                      <FeatureRow
                        // Remount when the saved mapping changes so drafts never shadow fresh server data.
                        key={`${feature.feature}:${feature.mapping?.provider ?? ''}:${feature.mapping?.model ?? ''}:${JSON.stringify(feature.mapping?.params ?? {})}`}
                        feature={feature}
                        providers={providers}
                      />
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
