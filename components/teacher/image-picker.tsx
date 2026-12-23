'use client'

import { useState, useTransition, type ReactElement } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { IconLoader2, IconSparkles } from '@tabler/icons-react'

import { generateAiImageAction } from '@/app/actions/teacher/ai-image'
import { AssetLibrary } from '@/components/assets/asset-library'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'

interface ImagePickerProps {
  /** Receives the public URL of the uploaded or picked image. */
  onSelect: (url: string) => void
  /** Element that opens the picker (rendered through `render`). */
  trigger: ReactElement
}

/**
 * Pick any image the school already owns (course covers, landing page,
 * certificates, AI images…) or drop a new one; a single new upload is
 * selected automatically.
 */
export function ImagePicker({ onSelect, trigger }: ImagePickerProps) {
  const t = useTranslations('dashboard.teacher.imagePicker')
  const [open, setOpen] = useState(false)
  const [aiPrompt, setAiPrompt] = useState('')
  const [isGenerating, startTransition] = useTransition()

  function handleGenerate() {
    if (!aiPrompt.trim() || isGenerating) return
    startTransition(async () => {
      const res = await generateAiImageAction(aiPrompt)
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success('AI image generated!')
      onSelect(res.url)
      setAiPrompt('')
      setOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {open && (
          <div className="space-y-4">
            <div className="flex flex-col gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 sm:flex-row sm:items-center">
              <Input
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleGenerate()
                  }
                }}
                placeholder="Describe an image to generate with AI (e.g. Modern Python & AI bootcamp course cover)..."
                disabled={isGenerating}
                className="bg-background"
                data-testid="ai-image-prompt-input"
              />
              <Button
                type="button"
                onClick={handleGenerate}
                disabled={isGenerating || !aiPrompt.trim()}
                className="shrink-0 gap-1.5"
                data-testid="ai-image-generate-btn"
              >
                {isGenerating ? (
                  <IconLoader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <IconSparkles className="h-4 w-4" />
                )}
                {isGenerating ? 'Generating...' : 'Generate with AI'}
              </Button>
            </div>
            <AssetLibrary
              mode="pick"
              kind="image"
              onSelect={(url) => {
                onSelect(url)
                setOpen(false)
              }}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
