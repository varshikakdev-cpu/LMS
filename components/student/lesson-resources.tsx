'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  IconPaperclip,
  IconDownload,
  IconEye,
  IconFile,
  IconFileTypePdf,
  IconFileSpreadsheet,
  IconFileText,
  IconPhoto,
  IconLoader2,
} from '@tabler/icons-react'
import { getResourceDownloadUrl } from '@/app/actions/teacher/lesson-resources'

interface Resource {
  id: number
  file_name: string
  file_size: number
  mime_type: string
}

interface LessonResourcesProps {
  resources: Resource[]
}

function getFileIcon(mimeType: string) {
  if (mimeType === 'application/pdf') return <IconFileTypePdf className="h-5 w-5 text-red-500" />
  if (mimeType.includes('spreadsheet') || mimeType.includes('excel') || mimeType === 'text/csv')
    return <IconFileSpreadsheet className="h-5 w-5 text-emerald-500" />
  if (mimeType.includes('word') || mimeType.includes('document'))
    return <IconFileText className="h-5 w-5 text-blue-500" />
  if (mimeType.startsWith('image/')) return <IconPhoto className="h-5 w-5 text-violet-500" />
  return <IconFile className="h-5 w-5 text-muted-foreground" />
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function canInlinePreview(mimeType: string) {
  return mimeType === 'application/pdf' || mimeType.startsWith('image/')
}

interface PreviewState {
  title: string
  url: string
  mimeType: string
}

export function LessonResources({ resources }: LessonResourcesProps) {
  const t = useTranslations('components.lessons')
  const [downloadingId, setDownloadingId] = useState<number | null>(null)
  const [previewingId, setPreviewingId] = useState<number | null>(null)
  const [previewResource, setPreviewResource] = useState<PreviewState | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  if (!resources.length) return null

  async function handlePreview(resource: Resource) {
    setPreviewingId(resource.id)
    setDownloadError(null)
    try {
      const result = await getResourceDownloadUrl(resource.id)
      if (result.success && result.data) {
        const rawUrl = result.data.url
        const inlineUrl = rawUrl.startsWith('/')
          ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}disposition=inline`
          : rawUrl
        setPreviewResource({
          title: resource.file_name,
          url: inlineUrl,
          mimeType: resource.mime_type,
        })
      } else {
        setDownloadError(result.success ? 'Failed to load preview' : result.error)
      }
    } catch {
      setDownloadError('Failed to load preview')
    } finally {
      setPreviewingId(null)
    }
  }

  async function handleDownload(resourceId: number) {
    setDownloadingId(resourceId)
    setDownloadError(null)
    try {
      const result = await getResourceDownloadUrl(resourceId)
      if (result.success && result.data) {
        const link = document.createElement('a')
        link.href = result.data.url
        link.rel = 'noopener noreferrer'
        document.body.appendChild(link)
        link.click()
        link.remove()
      } else {
        setDownloadError(result.success ? 'Failed to download file' : result.error)
      }
    } catch {
      setDownloadError('Failed to download file')
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-3">
        <IconPaperclip className="h-4 w-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold">{t('resources')}</h3>
      </div>

      {downloadError && (
        <p className="mb-3 text-xs text-destructive">{downloadError}</p>
      )}

      <div className="space-y-1.5">
        {resources.map((resource) => (
          <div
            key={resource.id}
            className="flex items-center gap-3 rounded-lg border bg-background px-3 py-2.5"
          >
            {getFileIcon(resource.mime_type)}

            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{resource.file_name}</p>
              <p className="text-xs text-muted-foreground">{formatFileSize(resource.file_size)}</p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {canInlinePreview(resource.mime_type) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 text-muted-foreground hover:text-brand-text"
                  onClick={() => handlePreview(resource)}
                  disabled={previewingId === resource.id}
                  data-testid={`preview-resource-${resource.id}`}
                >
                  {previewingId === resource.id ? (
                    <IconLoader2 className="h-4 w-4 motion-safe:animate-spin" />
                  ) : (
                    <IconEye className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline text-xs">Preview</span>
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 text-muted-foreground hover:text-brand-text"
                onClick={() => handleDownload(resource.id)}
                disabled={downloadingId === resource.id}
              >
                {downloadingId === resource.id ? (
                  <IconLoader2 className="h-4 w-4 motion-safe:animate-spin" />
                ) : (
                  <IconDownload className="h-4 w-4" />
                )}
                <span className="hidden sm:inline text-xs">{t('downloadFile')}</span>
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={Boolean(previewResource)} onOpenChange={(open) => !open && setPreviewResource(null)}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle className="truncate">{previewResource?.title}</DialogTitle>
          </DialogHeader>
          {previewResource && (
            <div className="mt-2 max-h-[75vh] w-full overflow-auto rounded-lg border bg-muted/20">
              {previewResource.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewResource.url}
                  title={previewResource.title}
                  className="h-[70vh] w-full border-0"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewResource.url}
                  alt={previewResource.title}
                  className="mx-auto max-h-[70vh] w-auto object-contain"
                />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
