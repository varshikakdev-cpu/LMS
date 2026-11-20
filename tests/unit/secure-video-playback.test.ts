/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  getLessonVideoPlayback,
  recordLessonVideoProgress,
} from '@/app/actions/student/video'
import {
  requestVideoUploadSession,
  confirmVideoUpload,
  deleteVideoAsset,
} from '@/app/actions/teacher/video'

// Mock server-only and next/cache
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

const mockTenantId = '00000000-0000-0000-0000-000000000001'
const mockTeacherId = 't1000000-0000-0000-0000-000000000001'
const mockStudentId = 's1000000-0000-0000-0000-000000000001'

let mockRole: 'student' | 'teacher' | 'admin' = 'student'
let mockUserId = mockStudentId
let mockHasCourseAccess = true

interface CourseRow {
  course_id: number
  author_id: string
  tenant_id: string
  status: string
  require_sequential_completion: boolean
}

interface LessonRow {
  id: number
  course_id: number
  module_id: string | null
  tenant_id: string
  title: string
  sequence: number
  status: string
  is_preview: boolean
  video_url: string | null
  video_asset_id: string | null
}

interface VideoAssetRow {
  id: string
  tenant_id: string
  course_id: number
  lesson_id: number
  module_id: string | null
  provider: string
  provider_video_id: string
  status: string
  duration_seconds: number | null
  require_signed_urls: boolean
  upload_url: string | null
  created_by: string
}

interface CompletionRow {
  id: number
  user_id: string
  lesson_id: number
  completed_at: string
}

let mockCourses: CourseRow[] = []
let mockLessons: LessonRow[] = []
let mockVideoAssets: VideoAssetRow[] = []
let mockCompletions: CompletionRow[] = []

const mockSupabase = {
  from: (table: string) => {
    const currentTable = table
    const filters: Record<string, unknown> = {}

    const builder: any = {
      select: vi.fn(() => builder),
      insert: vi.fn((payload: any) => {
        if (currentTable === 'lesson_video_assets') {
          const row: VideoAssetRow = {
            id: payload.id || `asset-${mockVideoAssets.length + 1}`,
            tenant_id: payload.tenant_id,
            course_id: payload.course_id,
            lesson_id: payload.lesson_id,
            module_id: payload.module_id || null,
            provider: payload.provider || 'cloudflare_stream',
            provider_video_id: payload.provider_video_id,
            status: payload.status || 'uploading',
            duration_seconds: payload.duration_seconds ?? null,
            require_signed_urls: payload.require_signed_urls ?? true,
            upload_url: payload.upload_url || null,
            created_by: payload.created_by,
          }
          mockVideoAssets.push(row)
          return {
            select: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({ data: row, error: null }),
            })),
          }
        }
        if (currentTable === 'lesson_completions') {
          const row: CompletionRow = {
            id: mockCompletions.length + 1,
            user_id: payload.user_id,
            lesson_id: payload.lesson_id,
            completed_at: payload.completed_at || new Date().toISOString(),
          }
          mockCompletions.push(row)
          return Promise.resolve({ error: null })
        }
        return Promise.resolve({ error: null })
      }),
      update: vi.fn((payload: any) => {
        return {
          eq: vi.fn((col1: string, val1: any) => {
            return {
              eq: vi.fn((col2: string, val2: any) => {
                if (currentTable === 'lesson_video_assets') {
                  const target = mockVideoAssets.find(
                    (a) => (a as any)[col1] === val1 && (a as any)[col2] === val2
                  )
                  if (target) Object.assign(target, payload)
                }
                if (currentTable === 'lessons') {
                  const target = mockLessons.find(
                    (l) => (l as any)[col1] === val1 && (l as any)[col2] === val2
                  )
                  if (target) Object.assign(target, payload)
                }
                return Promise.resolve({ error: null })
              }),
            }
          }),
        }
      }),
      delete: vi.fn(() => ({
        eq: vi.fn((col1: string, val1: any) => ({
          eq: vi.fn((col2: string, val2: any) => ({
            eq: vi.fn((col3: string, val3: any) => {
              if (currentTable === 'lesson_video_assets') {
                const idx = mockVideoAssets.findIndex(
                  (a) => (a as any)[col1] === val1 && (a as any)[col2] === val2 && (a as any)[col3] === val3
                )
                if (idx !== -1) mockVideoAssets.splice(idx, 1)
              }
              return Promise.resolve({ error: null })
            }),
          })),
        })),
      })),
      eq: vi.fn((col: string, val: any) => {
        filters[col] = val
        return builder
      }),
      order: vi.fn(() => builder),
      limit: vi.fn(() => builder),
      single: vi.fn(() => {
        if (currentTable === 'courses') {
          const c = mockCourses.find((item) => {
            for (const k in filters) {
              if ((item as any)[k] !== filters[k]) return false
            }
            return true
          })
          return Promise.resolve({ data: c || null, error: c ? null : { message: 'Course not found' } })
        }
        if (currentTable === 'lessons') {
          const l = mockLessons.find((item) => {
            for (const k in filters) {
              if ((item as any)[k] !== filters[k]) return false
            }
            return true
          })
          return Promise.resolve({ data: l || null, error: l ? null : { message: 'Lesson not found' } })
        }
        if (currentTable === 'lesson_video_assets') {
          const a = mockVideoAssets.find((item) => {
            for (const k in filters) {
              if ((item as any)[k] !== filters[k]) return false
            }
            return true
          })
          return Promise.resolve({ data: a || null, error: a ? null : { message: 'Asset not found' } })
        }
        return Promise.resolve({ data: null, error: null })
      }),
      maybeSingle: vi.fn(() => {
        if (currentTable === 'lesson_video_assets') {
          const a = mockVideoAssets.find((item) => {
            for (const k in filters) {
              if ((item as any)[k] !== filters[k]) return false
            }
            return true
          })
          return Promise.resolve({ data: a || null, error: null })
        }
        if (currentTable === 'lesson_completions') {
          const comp = mockCompletions.find((item) => {
            for (const k in filters) {
              if ((item as any)[k] !== filters[k]) return false
            }
            return true
          })
          return Promise.resolve({ data: comp || null, error: null })
        }
        return Promise.resolve({ data: null, error: null })
      }),
      then: (resolve: (val: any) => void) => {
        if (currentTable === 'course_modules') return resolve({ data: [], error: null })
        if (currentTable === 'lessons') return resolve({ data: mockLessons, error: null })
        if (currentTable === 'lesson_completions') return resolve({ data: mockCompletions, error: null })
        return resolve({ data: [], error: null })
      },
    }

    return builder
  },
}

vi.mock('@/lib/actions/utils', () => ({
  actionHandler: async (fn: () => Promise<any>) => {
    try {
      const data = await fn()
      return { success: true, data }
    } catch (err: any) {
      return { success: false, error: err.message }
    }
  },
  authenticateUser: vi.fn(async () => ({
    userId: mockUserId,
    tenantId: mockTenantId,
    role: mockRole,
    supabase: mockSupabase,
  })),
  requireTeacherOrAdmin: vi.fn(async () => {
    if (mockRole !== 'teacher' && mockRole !== 'admin') {
      throw new Error('Unauthorized: Teacher or admin access required')
    }
    return {
      userId: mockTeacherId,
      tenantId: mockTenantId,
      role: mockRole,
      supabase: mockSupabase,
    }
  }),
  verifyCourseOwnership: vi.fn(async (_ctx: any, courseId: number) => {
    const course = mockCourses.find((c) => c.course_id === courseId && c.tenant_id === mockTenantId)
    if (!course) throw new Error('Course not found')
    if (mockRole !== 'admin' && course.author_id !== mockTeacherId) {
      throw new Error('Unauthorized: You can only modify your own courses')
    }
    return course
  }),
}))

vi.mock('@/lib/services/course-access', () => ({
  hasCourseAccess: vi.fn(async () => mockHasCourseAccess),
}))

describe('Secure Video Playback & Content Protection (Slice 2.4)', () => {
  beforeEach(() => {
    mockCourses = []
    mockLessons = []
    mockVideoAssets = []
    mockCompletions = []
    mockRole = 'student'
    mockUserId = mockStudentId
    mockHasCourseAccess = true
    vi.clearAllMocks()

    // Baseline test course & lesson
    mockCourses.push({
      course_id: 101,
      author_id: mockTeacherId,
      tenant_id: mockTenantId,
      status: 'published',
      require_sequential_completion: false,
    })

    mockLessons.push({
      id: 501,
      course_id: 101,
      module_id: null,
      tenant_id: mockTenantId,
      title: 'Introduction to Algorithms',
      sequence: 1,
      status: 'published',
      is_preview: false,
      video_url: 'stream://cf-stream-uid-999',
      video_asset_id: 'asset-1',
    })

    mockVideoAssets.push({
      id: 'asset-1',
      tenant_id: mockTenantId,
      course_id: 101,
      lesson_id: 501,
      module_id: null,
      provider: 'cloudflare_stream',
      provider_video_id: 'cf-stream-uid-999',
      status: 'ready',
      duration_seconds: 420,
      require_signed_urls: true,
      upload_url: null,
      created_by: mockTeacherId,
    })
  })

  it('authorizes signed playback for enrolled student with active entitlement', async () => {
    mockRole = 'student'
    mockHasCourseAccess = true

    const res = await getLessonVideoPlayback(101, 501)
    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.data.type).toBe('stream')
      expect(res.data.token).toBeDefined()
      expect(res.data.manifestUrl).toContain('manifest/video.m3u8')
      expect(res.data.iframeUrl).toContain('iframe.videodelivery.net')
      expect(res.data.watermarkText).toBeDefined()
      expect(res.data.durationSeconds).toBe(420)
    }
  })

  it('rejects video playback for unenrolled student without entitlement', async () => {
    mockRole = 'student'
    mockHasCourseAccess = false

    const res = await getLessonVideoPlayback(101, 501)
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/Active course enrollment required/)
    }
  })

  it('permits video playback on preview lessons even for unenrolled students', async () => {
    mockRole = 'student'
    mockHasCourseAccess = false // Not enrolled!
    mockLessons[0].is_preview = true // Marked preview

    const res = await getLessonVideoPlayback(101, 501)
    expect(res.success).toBe(true)
    if (res.success) {
      expect(res.data.isPreview).toBe(true)
      expect(res.data.token).toBeDefined()
    }
  })

  it('blocks students from accessing videos of unpublished lessons', async () => {
    mockRole = 'student'
    mockHasCourseAccess = true
    mockLessons[0].status = 'draft'

    const res = await getLessonVideoPlayback(101, 501)
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/Lesson is not available/)
    }
  })

  it('allows course author to preview videos of draft lessons', async () => {
    mockRole = 'teacher'
    mockUserId = mockTeacherId
    mockLessons[0].status = 'draft'

    const res = await getLessonVideoPlayback(101, 501)
    expect(res.success).toBe(true)
  })

  it('rejects playback request if video asset is still processing', async () => {
    mockRole = 'student'
    mockVideoAssets[0].status = 'processing'

    const res = await getLessonVideoPlayback(101, 501)
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/Video is currently processing/)
    }
  })

  it('rejects video upload request from unauthorized non-author instructor', async () => {
    mockRole = 'teacher'
    // Course owned by someone else
    mockCourses[0].author_id = 'other-teacher-999'

    const res = await requestVideoUploadSession(101, 501)
    expect(res.success).toBe(false)
    if (!res.success) {
      expect(res.error).toMatch(/You can only modify your own courses/)
    }
  })

  it('allows course author to create direct upload session and confirm video upload', async () => {
    mockRole = 'teacher'
    mockUserId = mockTeacherId

    const uploadRes = await requestVideoUploadSession(101, 501)
    expect(uploadRes.success).toBe(true)
    if (uploadRes.success) {
      expect(uploadRes.data.uploadUrl).toBeDefined()
      expect(uploadRes.data.providerVideoId).toBeDefined()

      // Confirm upload
      const confirmRes = await confirmVideoUpload(101, 501, uploadRes.data.providerVideoId)
      expect(confirmRes.success).toBe(true)
      expect(mockLessons[0].video_url).toContain(uploadRes.data.providerVideoId)
    }
  })

  it('deletes video asset and unlinks it from the lesson', async () => {
    mockRole = 'teacher'
    mockUserId = mockTeacherId

    const res = await deleteVideoAsset(101, 501, 'asset-1')
    expect(res.success).toBe(true)
    expect(mockVideoAssets).toHaveLength(0)
    expect(mockLessons[0].video_asset_id).toBeNull()
  })

  it('records video progress and atomically completes lesson at 85%+', async () => {
    mockRole = 'student'
    mockUserId = mockStudentId

    // 50% does not complete
    const midRes = await recordLessonVideoProgress(101, 501, 50)
    expect(midRes.success).toBe(true)
    expect(mockCompletions).toHaveLength(0)

    // 90% completes lesson
    const compRes = await recordLessonVideoProgress(101, 501, 90)
    expect(compRes.success).toBe(true)
    if (compRes.success) {
      expect(compRes.data.newlyCompleted).toBe(true)
    }
    expect(mockCompletions).toHaveLength(1)
    expect(mockCompletions[0].lesson_id).toBe(501)

    // Repeated call at 95% does not create duplicate completion
    const dupRes = await recordLessonVideoProgress(101, 501, 95)
    expect(dupRes.success).toBe(true)
    if (dupRes.success) {
      expect(dupRes.data.newlyCompleted).toBe(false)
    }
    expect(mockCompletions).toHaveLength(1)
  })
})
