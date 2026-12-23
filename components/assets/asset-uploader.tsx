'use client'

import { useRef, useState } from 'react'
import { IconLoader2, IconUpload, IconX } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { useTenant } from '@/components/tenant/tenant-provider'
import { cn } from '@/lib/utils'

export const LIBRARY_BUCKET = 'tenant-assets'
const MAX_SIZE = 10 * 1024 * 1024
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp'])

interface AssetUploaderProps {
  /** Receives the public URLs (`/api/storage/files/...`) of uploaded files. */
  onUploaded: (urls: string[]) => void
  maxFiles?: number
}

function uploadAssetWithProgress(
  file: File,
  tenantId: string,
  onProgress: (pct: number) => void,
  signal: AbortSignal,
): Promise<{ url?: string; error?: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/storage/upload')

    const onAbort = () => xhr.abort()
    if (signal.aborted) {
      resolve({ error: 'Upload cancelled' })
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)))
      }
    }
    xhr.onload = () => {
      signal.removeEventListener('abort', onAbort)
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as { url?: string; error?: string }
        if (xhr.status >= 200 && xhr.status < 300 && parsed.url) {
          onProgress(100)
          resolve({ url: parsed.url })
        } else {
          resolve({ error: parsed.error || `Upload failed (${xhr.status})` })
        }
      } catch {
        resolve({ error: `Upload failed (${xhr.status})` })
      }
    }
    xhr.onerror = () => {
      signal.removeEventListener('abort', onAbort)
      resolve({ error: 'Network error during upload' })
    }
    xhr.onabort = () => {
      signal.removeEventListener('abort', onAbort)
      resolve({ error: 'Upload cancelled' })
    }

    const fd = new FormData()
    fd.append('file', file)
    fd.append('bucket', LIBRARY_BUCKET)
    fd.append('tenantId', tenantId)
    xhr.send(fd)
  })
}

/**
 * Direct-to-VPS image uploader backed by `/api/storage/upload` (`tenant-assets`).
 */
export function AssetUploader({ onUploaded, maxFiles = 10 }: AssetUploaderProps) {
  const tenant = useTenant()
  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!tenant?.id) return null

  const processFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || uploading) return
    const selected = Array.from(fileList).slice(0, maxFiles)
    setError(null)

    for (const f of selected) {
      if (!ALLOWED_MIME.has(f.type)) {
        setError(`${f.name}: unsupported image format. Use JPG, PNG, GIF, or WebP.`)
        return
      }
      if (f.size > MAX_SIZE) {
        setError(`${f.name}: exceeds 10MB limit.`)
        return
      }
    }

    const controller = new AbortController()
    abortRef.current = controller
    setUploading(true)
    setProgress(0)

    const uploadedUrls: string[] = []
    try {
      for (let i = 0; i < selected.length; i++) {
        const res = await uploadAssetWithProgress(
          selected[i],
          tenant.id,
          (filePct) => {
            const overall = Math.round(((i * 100 + filePct) / selected.length))
            setProgress(overall)
          },
          controller.signal,
        )
        if (res.error || !res.url) {
          setError(res.error || 'Upload failed')
          break
        }
        uploadedUrls.push(res.url)
      }
      if (uploadedUrls.length > 0) {
        onUploaded(uploadedUrls)
      }
    } finally {
      abortRef.current = null
      setUploading(false)
      setProgress(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void processFiles(e.dataTransfer.files)
        }}
        onClick={() => !uploading && inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
            e.preventDefault()
            inputRef.current?.click()
          }
        }}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors',
          dragging ? 'border-primary bg-primary/5' : 'border-border bg-muted/20 hover:bg-muted/40',
          uploading && 'cursor-default opacity-80',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          multiple={maxFiles > 1}
          accept="image/jpeg,image/png,image/gif,image/webp"
          className="hidden"
          onChange={(e) => void processFiles(e.target.files)}
          disabled={uploading}
        />
        {uploading ? (
          <div className="flex flex-col items-center gap-2">
            <IconLoader2 className="h-7 w-7 text-primary motion-safe:animate-spin" />
            <p className="text-sm font-medium">
              Uploading{progress !== null ? ` (${progress}%)` : '…'}
            </p>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation()
                abortRef.current?.abort()
              }}
            >
              <IconX className="mr-1 h-3.5 w-3.5" />
              Cancel
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-1.5">
            <IconUpload className="h-7 w-7 text-muted-foreground" />
            <p className="text-sm font-medium">Drop or click to upload image{maxFiles > 1 ? 's' : ''}</p>
            <p className="text-xs text-muted-foreground">JPG, PNG, GIF, or WebP up to 10MB</p>
          </div>
        )}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
