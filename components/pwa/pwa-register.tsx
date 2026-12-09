'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { clearAllAristotleClientSessions } from '@/components/aristotle/use-aristotle-guarded-chat'

export async function clearPwaAndClientState(): Promise<void> {
  clearAllAristotleClientSessions()
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      reg?.active?.postMessage({ type: 'LOGOUT' })
    } catch {
      // ignore SW messaging error
    }
  }
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys()
      await Promise.all(keys.map((k) => window.caches.delete(k)))
    } catch {
      // ignore cache API error
    }
  }
}

export function PwaRegister() {
  const t = useTranslations('common')
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return

    if (process.env.NODE_ENV !== 'production') {
      // Dev mode serves mutable /_next/static/chunks/* URLs; unregister any
      // stale SW and purge its cache so edits never hydrate against old chunks.
      navigator.serviceWorker.getRegistrations().then((regs) => {
        regs.forEach((r) => {
          void r.unregister()
        })
      }).catch(() => undefined)
      if ('caches' in window) {
        window.caches.keys().then((keys) => {
          keys.filter((k) => k.startsWith('makt-static')).forEach((k) => {
            void window.caches.delete(k)
          })
        }).catch(() => undefined)
      }
      return
    }

    let active = true
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (!active) return
        if (reg.waiting) {
          setWaitingWorker(reg.waiting)
        }
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing
          if (!newWorker) return
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(newWorker)
            }
          })
        })
      })
      .catch(() => {
        // SW registration optional in unsupported contexts
      })

    return () => {
      active = false
    }
  }, [])

  if (!waitingWorker) return null

  return (
    <div
      role="status"
      data-testid="pwa-update-banner"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-card-foreground shadow-lg"
    >
      <span>{t('pwaUpdateAvailable')}</span>
      <Button
        size="sm"
        variant="default"
        onClick={() => {
          waitingWorker.postMessage({ type: 'SKIP_WAITING' })
          window.location.reload()
        }}
      >
        {t('reload')}
      </Button>
    </div>
  )
}
