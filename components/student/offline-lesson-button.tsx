'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Download, Check, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  listOfflineLessons,
  removeOfflineLesson,
  saveOfflineLesson,
} from '@/lib/offline/lesson-store'

export function OfflineLessonButton({
  tenantId,
  userId,
  courseId,
  courseTitle,
  lessonId,
  lessonTitle,
  lessonContent,
}: {
  tenantId: string
  userId: string
  courseId: number
  courseTitle: string
  lessonId: number
  lessonTitle: string
  lessonContent: string
}) {
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const existing = listOfflineLessons(tenantId, userId)
    setSaved(existing.some((l) => l.lessonId === lessonId))
  }, [tenantId, userId, lessonId])

  const handleToggle = () => {
    if (saved) {
      removeOfflineLesson(tenantId, userId, lessonId)
      setSaved(false)
      toast.success('Removed from offline library')
      return
    }
    saveOfflineLesson(tenantId, userId, {
      lessonId,
      courseId,
      courseTitle,
      title: lessonTitle,
      content: lessonContent,
    })
    setSaved(true)
    toast.success('Saved for offline reading')
  }

  return (
    <Button
      type="button"
      size="sm"
      variant={saved ? 'secondary' : 'outline'}
      onClick={handleToggle}
      className="gap-1.5"
    >
      {saved ? (
        <>
          <Check className="h-3.5 w-3.5 text-primary" />
          Saved Offline
          <Trash2 className="ml-1 h-3 w-3 text-muted-foreground" />
        </>
      ) : (
        <>
          <Download className="h-3.5 w-3.5" />
          Save for Offline
        </>
      )}
    </Button>
  )
}
