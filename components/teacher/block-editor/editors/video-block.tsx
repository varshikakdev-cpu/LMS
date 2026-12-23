'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'

import type { VideoBlock } from '../types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTenant } from '@/components/tenant/tenant-provider'
import { isDirectVideoUrl, uploadCourseVideo } from '@/lib/storage/lesson-video-upload'
import { getEmbedUrl, VIDEO_IFRAME_ALLOW } from '@/lib/video/embed'
import { IconVideo, IconAlertCircle, IconUpload, IconLoader2, IconX } from '@tabler/icons-react'

interface VideoBlockEditorProps {
  block: VideoBlock
  onChange: (updates: Partial<VideoBlock>) => void
}

export function VideoBlockEditor({ block, onChange }: VideoBlockEditorProps) {
  const t = useTranslations('dashboard.teacher.lessonEditor.blockEditor')
  const tl = useTranslations('dashboard.teacher.lessonEditor')
  const tenant = useTenant()
  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const embedUrl = getEmbedUrl(block.url)
  const isDirectVideo = !embedUrl && isDirectVideoUrl(block.url)
  const hasUrl = block.url.trim().length > 0
  const isInvalid = hasUrl && !embedUrl && !isDirectVideo

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file || !tenant?.id) return
    const controller = new AbortController()
    abortRef.current = controller
    setUploading(true)
    setUploadProgress(0)
    setUploadError(null)
    try {
      const res = await uploadCourseVideo(file, tenant.id, {
        signal: controller.signal,
        onProgress: (pct) => setUploadProgress(pct),
      })
      if (res.success) onChange({ url: res.url })
      else setUploadError(res.error)
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : tl('videoUploadError'))
    } finally {
      abortRef.current = null
      setUploading(false)
      setUploadProgress(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2 text-sm font-medium">
        <div className="flex items-center gap-2">
          <IconVideo className="h-4 w-4 text-primary" />
          {t('blocks.video.label')}
        </div>
        <div className="flex items-center gap-1">
          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/ogg"
            className="hidden"
            onChange={handleUpload}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? (
              <IconLoader2 className="mr-1.5 h-3.5 w-3.5 motion-safe:animate-spin" />
            ) : (
              <IconUpload className="mr-1.5 h-3.5 w-3.5" />
            )}
            {uploading
              ? `${tl('videoUploading')}${uploadProgress !== null ? ` ${uploadProgress}%` : ''}`
              : tl('videoUpload')}
          </Button>
          {uploading && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => abortRef.current?.abort()}
            >
              <IconX className="h-3.5 w-3.5" />
            </Button>
          )}
          {hasUrl && !uploading && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange({ url: '' })}
            >
              <IconX className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
      <Input
        value={block.url}
        onChange={(e) => onChange({ url: e.target.value })}
        placeholder={t('video.urlPlaceholder')}
      />
      {uploadError && <p className="text-xs text-destructive">{uploadError}</p>}
      {isInvalid && (
        <div className="flex items-center gap-2 text-sm text-destructive">
          <IconAlertCircle className="h-4 w-4 flex-shrink-0" />
          <span>{t('video.unrecognized')}</span>
        </div>
      )}
      {isDirectVideo && (
        <div className="mt-2 aspect-video overflow-hidden rounded-md bg-black">
          <video
            src={block.url}
            controls
            playsInline
            preload="metadata"
            className="h-full w-full object-contain"
          />
        </div>
      )}
      {embedUrl && (
        <div className="mt-2 aspect-video overflow-hidden rounded-md bg-muted">
          <iframe
            src={embedUrl}
            className="h-full w-full"
            allowFullScreen
            allow={VIDEO_IFRAME_ALLOW}
            referrerPolicy="strict-origin-when-cross-origin"
            title={t('video.previewTitle')}
          />
        </div>
      )}
    </div>
  )
}
