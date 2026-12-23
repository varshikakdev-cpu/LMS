'use client'

import { useEffect, useState } from 'react'

/**
 * Validates that a user-entered string is complete enough to attempt loading
 * as an `<img>` preview without firing broken requests on every keystroke.
 */
export function isPreviewableImageUrl(raw: string | null | undefined): boolean {
  const value = raw?.trim() ?? ''
  if (!value || /\s/.test(value)) return false
  if (value.startsWith('/')) {
    return (
      value.startsWith('/api/storage/files/') ||
      /\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$/i.test(value)
    )
  }
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const host = parsed.hostname.toLowerCase()
    if (!(host === 'localhost' || (host.includes('.') && !host.endsWith('.')))) {
      return false
    }
    return parsed.pathname.length > 1 || value.startsWith('http://localhost') || value.startsWith('https://')
  } catch {
    return false
  }
}

/**
 * Returns a debounced, validated URL safe to pass to `<img src>`, plus a resettable
 * failure flag so invalid or unreachable URLs never spam console errors while typing.
 */
export function useDebouncedImagePreview(rawUrl: string | null | undefined, delayMs = 300) {
  const [debouncedUrl, setDebouncedUrl] = useState(rawUrl?.trim() ?? '')
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  useEffect(() => {
    const trimmed = rawUrl?.trim() ?? ''
    if (!trimmed || trimmed.startsWith('/api/storage/files/')) {
      setDebouncedUrl(trimmed)
      return
    }
    const timer = setTimeout(() => {
      setDebouncedUrl(trimmed)
    }, delayMs)
    return () => clearTimeout(timer)
  }, [rawUrl, delayMs])

  const previewUrl =
    isPreviewableImageUrl(debouncedUrl) && failedUrl !== debouncedUrl ? debouncedUrl : null

  return {
    previewUrl,
    markFailed: () => setFailedUrl(debouncedUrl),
  }
}
