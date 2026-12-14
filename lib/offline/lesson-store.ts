export interface OfflineLessonRecord {
  lessonId: number
  courseId: number
  courseTitle: string
  title: string
  content: string
  savedAt: string
}

export interface QueuedOfflineCompletion {
  lessonId: number
  courseId: number
  completedAt: string
}

export function buildOfflineLessonsKey(tenantId: string, userId: string): string {
  return `hottn_offline_lessons_${tenantId}_${userId}`
}

export function buildOfflineQueueKey(tenantId: string, userId: string): string {
  return `hottn_offline_queue_${tenantId}_${userId}`
}

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return null
}

export function listOfflineLessons(
  tenantId: string,
  userId: string,
  storage?: Storage,
): OfflineLessonRecord[] {
  const store = getStorage(storage)
  if (!store) return []
  try {
    const raw = store.getItem(buildOfflineLessonsKey(tenantId, userId))
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as OfflineLessonRecord[]) : []
  } catch {
    return []
  }
}

export function saveOfflineLesson(
  tenantId: string,
  userId: string,
  lesson: Omit<OfflineLessonRecord, 'savedAt'>,
  storage?: Storage,
): OfflineLessonRecord[] {
  const store = getStorage(storage)
  if (!store) return []
  const existing = listOfflineLessons(tenantId, userId, store).filter(
    (l) => l.lessonId !== lesson.lessonId,
  )
  const updated: OfflineLessonRecord[] = [
    { ...lesson, content: lesson.content.slice(0, 120_000), savedAt: new Date().toISOString() },
    ...existing,
  ].slice(0, 50)
  store.setItem(buildOfflineLessonsKey(tenantId, userId), JSON.stringify(updated))
  return updated
}

export function removeOfflineLesson(
  tenantId: string,
  userId: string,
  lessonId: number,
  storage?: Storage,
): OfflineLessonRecord[] {
  const store = getStorage(storage)
  if (!store) return []
  const updated = listOfflineLessons(tenantId, userId, store).filter((l) => l.lessonId !== lessonId)
  store.setItem(buildOfflineLessonsKey(tenantId, userId), JSON.stringify(updated))
  return updated
}

export function listQueuedCompletions(
  tenantId: string,
  userId: string,
  storage?: Storage,
): QueuedOfflineCompletion[] {
  const store = getStorage(storage)
  if (!store) return []
  try {
    const raw = store.getItem(buildOfflineQueueKey(tenantId, userId))
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as QueuedOfflineCompletion[]) : []
  } catch {
    return []
  }
}

export function enqueueOfflineCompletion(
  tenantId: string,
  userId: string,
  item: { lessonId: number; courseId: number },
  storage?: Storage,
): QueuedOfflineCompletion[] {
  const store = getStorage(storage)
  if (!store) return []
  const existing = listQueuedCompletions(tenantId, userId, store)
  if (existing.some((q) => q.lessonId === item.lessonId)) {
    return existing
  }
  const updated: QueuedOfflineCompletion[] = [
    ...existing,
    { lessonId: item.lessonId, courseId: item.courseId, completedAt: new Date().toISOString() },
  ]
  store.setItem(buildOfflineQueueKey(tenantId, userId), JSON.stringify(updated))
  return updated
}

export function clearSyncedCompletions(
  tenantId: string,
  userId: string,
  syncedLessonIds: number[],
  storage?: Storage,
): void {
  const store = getStorage(storage)
  if (!store) return
  const syncedSet = new Set(syncedLessonIds)
  const remaining = listQueuedCompletions(tenantId, userId, store).filter(
    (q) => !syncedSet.has(q.lessonId),
  )
  store.setItem(buildOfflineQueueKey(tenantId, userId), JSON.stringify(remaining))
}

export function clearOfflineLessonsForUser(
  tenantId: string,
  userId: string,
  storage?: Storage,
): void {
  const store = getStorage(storage)
  if (!store) return
  store.removeItem(buildOfflineLessonsKey(tenantId, userId))
  store.removeItem(buildOfflineQueueKey(tenantId, userId))
}
