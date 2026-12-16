import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockGetApiAuthContext = vi.fn()

vi.mock('@/lib/supabase/api-auth', () => ({
  getApiAuthContext: mockGetApiAuthContext,
}))

function createMockStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k)
    },
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
  }
}

describe('Milestone 16 — Mobile & Offline Learning', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('isolates offline lessons & sync queue per (tenantId, userId) and purges on logout', async () => {
    const {
      saveOfflineLesson,
      listOfflineLessons,
      enqueueOfflineCompletion,
      listQueuedCompletions,
      clearSyncedCompletions,
      clearOfflineLessonsForUser,
    } = await import('@/lib/offline/lesson-store')

    const storage = createMockStorage()
    saveOfflineLesson(
      'tenant-1',
      'user-a',
      { lessonId: 101, courseId: 10, courseTitle: 'Python', title: 'Intro', content: 'Hello' },
      storage,
    )
    expect(listOfflineLessons('tenant-1', 'user-a', storage)).toHaveLength(1)
    expect(listOfflineLessons('tenant-1', 'user-b', storage)).toHaveLength(0)

    enqueueOfflineCompletion('tenant-1', 'user-a', { lessonId: 101, courseId: 10 }, storage)
    enqueueOfflineCompletion('tenant-1', 'user-a', { lessonId: 101, courseId: 10 }, storage)
    expect(listQueuedCompletions('tenant-1', 'user-a', storage)).toHaveLength(1)

    clearSyncedCompletions('tenant-1', 'user-a', [101], storage)
    expect(listQueuedCompletions('tenant-1', 'user-a', storage)).toHaveLength(0)

    clearOfflineLessonsForUser('tenant-1', 'user-a', storage)
    expect(listOfflineLessons('tenant-1', 'user-a', storage)).toHaveLength(0)
  })

  it('rejects unauthenticated callers and enforces enrollment + published status on POST /api/student/offline-sync', async () => {
    const { POST } = await import('@/app/api/student/offline-sync/route')

    mockGetApiAuthContext.mockResolvedValueOnce(null)
    const unauth = await POST(
      new NextRequest('https://hottn.com/api/student/offline-sync', {
        method: 'POST',
        body: JSON.stringify({ completions: [{ lessonId: 1, courseId: 10 }] }),
      }),
    )
    expect(unauth.status).toBe(401)

    const upsertMock = vi.fn().mockResolvedValue({ error: null })
    mockGetApiAuthContext.mockResolvedValueOnce({
      user: { id: 'student-1' },
      tenantId: 'tenant-1',
      supabase: {
        from: (table: string) => {
          if (table === 'enrollments') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      in: () => ({
                        limit: async () => ({ data: [{ course_id: 10 }] }),
                      }),
                    }),
                  }),
                }),
              }),
            }
          }
          if (table === 'lessons') {
            return {
              select: () => ({
                in: () => ({
                  eq: () => ({
                    eq: () => ({
                      limit: async () => ({
                        data: [
                          { id: 1, course_id: 10, status: 'published', publish_at: null },
                          { id: 2, course_id: 99, status: 'published', publish_at: null }, // not enrolled
                        ],
                      }),
                    }),
                  }),
                }),
              }),
            }
          }
          if (table === 'lesson_completions') {
            return { upsert: upsertMock }
          }
          return {}
        },
      },
    })

    const res = await POST(
      new NextRequest('https://hottn.com/api/student/offline-sync', {
        method: 'POST',
        body: JSON.stringify({
          completions: [
            { lessonId: 1, courseId: 10 },
            { lessonId: 2, courseId: 99 },
          ],
        }),
      }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { syncedLessonIds: number[]; rejectedLessonIds: number[] }
    expect(body.syncedLessonIds).toEqual([1])
    expect(body.rejectedLessonIds).toEqual([2])
    expect(upsertMock).toHaveBeenCalledTimes(1)
  })
})
