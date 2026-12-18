'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { BookOpen, CheckCircle2, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  clearSyncedCompletions,
  enqueueOfflineCompletion,
  listOfflineLessons,
  listQueuedCompletions,
  removeOfflineLesson,
  type OfflineLessonRecord,
} from '@/lib/offline/lesson-store'

function discoverOfflineBuckets(): Array<{ tenantId: string; userId: string }> {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const buckets: Array<{ tenantId: string; userId: string }> = []
  const prefix = 'hottn_offline_lessons_'
  for (let i = 0; i < window.localStorage.length; i++) {
    const key = window.localStorage.key(i)
    if (!key || !key.startsWith(prefix)) continue
    const rest = key.slice(prefix.length)
    const sep = rest.lastIndexOf('_')
    if (sep > 0) {
      buckets.push({ tenantId: rest.slice(0, sep), userId: rest.slice(sep + 1) })
    }
  }
  return buckets
}

export function OfflineLibraryClient() {
  const [lessons, setLessons] = useState<Array<OfflineLessonRecord & { tenantId: string; userId: string }>>([])
  const [activeLesson, setActiveLesson] = useState<(OfflineLessonRecord & { tenantId: string; userId: string }) | null>(null)
  const [queuedCount, setQueuedCount] = useState(0)
  const [syncing, setSyncing] = useState(false)

  const reload = useCallback(() => {
    const buckets = discoverOfflineBuckets()
    const all: Array<OfflineLessonRecord & { tenantId: string; userId: string }> = []
    let qCount = 0
    for (const b of buckets) {
      for (const l of listOfflineLessons(b.tenantId, b.userId)) {
        all.push({ ...l, tenantId: b.tenantId, userId: b.userId })
      }
      qCount += listQueuedCompletions(b.tenantId, b.userId).length
    }
    setLessons(all)
    setQueuedCount(qCount)
  }, [])

  const syncNow = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    const buckets = discoverOfflineBuckets()
    setSyncing(true)
    try {
      for (const b of buckets) {
        const queued = listQueuedCompletions(b.tenantId, b.userId)
        if (queued.length === 0) continue
        for (let i = 0; i < queued.length; i += 50) {
          const batch = queued.slice(i, i + 50)
          const res = await fetch('/api/student/offline-sync', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ completions: batch }),
          })
          if (!res.ok) {
            toast.error('Failed to sync offline completions. Please try again.')
            continue
          }
          const data = (await res.json()) as {
            syncedLessonIds?: number[]
            rejectedLessonIds?: number[]
          }
          if (Array.isArray(data.syncedLessonIds) && data.syncedLessonIds.length > 0) {
            clearSyncedCompletions(b.tenantId, b.userId, data.syncedLessonIds)
            toast.success(`Synced ${data.syncedLessonIds.length} offline completion(s)`)
          }
          if (Array.isArray(data.rejectedLessonIds) && data.rejectedLessonIds.length > 0) {
            clearSyncedCompletions(b.tenantId, b.userId, data.rejectedLessonIds)
            toast.error(`${data.rejectedLessonIds.length} offline completion(s) could not be synced and were cleared.`)
          }
        }
      }
      reload()
    } catch {
      toast.error('Network error while syncing offline completions.')
    } finally {
      setSyncing(false)
    }
  }, [reload])

  useEffect(() => {
    reload()
    window.addEventListener('online', syncNow)
    return () => window.removeEventListener('online', syncNow)
  }, [reload, syncNow])

  if (lessons.length === 0 && queuedCount === 0) {
    return null
  }

  return (
    <div className="mt-6 w-full max-w-2xl space-y-4 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
        <div className="flex items-center gap-2 text-xs">
          <BookOpen className="h-4 w-4 text-primary" />
          <span className="font-medium">{lessons.length} saved offline lesson(s)</span>
          {queuedCount > 0 && (
            <Badge variant="secondary">{queuedCount} pending sync</Badge>
          )}
        </div>
        {queuedCount > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={syncNow}
            disabled={syncing}
            className="gap-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {syncing ? 'Syncing...' : 'Sync Now'}
          </Button>
        )}
      </div>

      {activeLesson && (
        <div className="rounded-lg border bg-card p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs text-muted-foreground">{activeLesson.courseTitle}</p>
              <h3 className="text-base font-semibold">{activeLesson.title}</h3>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setActiveLesson(null)}>
              Close
            </Button>
          </div>
          <div className="max-h-72 overflow-y-auto whitespace-pre-wrap text-sm text-foreground border-t pt-3">
            {activeLesson.content}
          </div>
          <div className="flex justify-end border-t pt-3">
            <Button
              size="sm"
              onClick={() => {
                enqueueOfflineCompletion(activeLesson.tenantId, activeLesson.userId, {
                  lessonId: activeLesson.lessonId,
                  courseId: activeLesson.courseId,
                })
                reload()
                toast.success('Completion queued — will sync automatically when online')
              }}
              className="gap-1.5"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Mark Complete (Sync When Online)
            </Button>
          </div>
        </div>
      )}

      <div className="divide-y rounded-lg border bg-card">
        {lessons.map((l) => (
          <div
            key={`${l.tenantId}-${l.userId}-${l.lessonId}`}
            className="flex items-center justify-between gap-2 p-3"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{l.title}</p>
              <p className="truncate text-xs text-muted-foreground">{l.courseTitle}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button size="sm" variant="outline" onClick={() => setActiveLesson(l)}>
                Read
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  removeOfflineLesson(l.tenantId, l.userId, l.lessonId)
                  if (activeLesson?.lessonId === l.lessonId) setActiveLesson(null)
                  reload()
                }}
                aria-label={`Remove ${l.title}`}
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
