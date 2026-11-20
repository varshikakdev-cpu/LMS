import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  createDirectUploadSession,
  getStreamVideoDetails,
  generateSignedPlaybackToken,
  generateSessionWatermark,
  isLiveCloudflareStreamConfigured,
} from '@/lib/video/cloudflare-stream'

describe('Cloudflare Stream Video Provider & Signed Token Service (Slice 2.4)', () => {
  const mockTenantId = '00000000-0000-0000-0000-000000000001'
  const mockUserId = 'u1000000-0000-0000-0000-000000000001'
  const mockCourseId = 101
  const mockLessonId = 501

  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.CLOUDFLARE_STREAM_ACCOUNT_ID
    delete process.env.CLOUDFLARE_STREAM_API_TOKEN
  })

  it('detects live configuration presence or absence accurately', () => {
    expect(isLiveCloudflareStreamConfigured()).toBe(false)

    process.env.CLOUDFLARE_STREAM_ACCOUNT_ID = 'test-acc-123'
    process.env.CLOUDFLARE_STREAM_API_TOKEN = 'test-token-456'
    expect(isLiveCloudflareStreamConfigured()).toBe(true)
  })

  it('creates direct upload session with short-lived upload URL and tracking metadata', async () => {
    const session = await createDirectUploadSession({
      courseId: mockCourseId,
      lessonId: mockLessonId,
      tenantId: mockTenantId,
      userId: mockUserId,
      maxDurationSeconds: 7200,
    })

    expect(session.uploadUrl).toBeDefined()
    expect(session.providerVideoId).toBeDefined()
    expect(typeof session.providerVideoId).toBe('string')
    expect(session.providerVideoId.length).toBeGreaterThanOrEqual(16)
    expect(session.scheduledDeletion).toBeDefined()
  })

  it('retrieves video processing details and maps ready state', async () => {
    const details = await getStreamVideoDetails('test-video-uid-123')

    expect(details.providerVideoId).toBe('test-video-uid-123')
    expect(details.status).toBe('ready')
    expect(details.readyToStream).toBe(true)
    expect(details.durationSeconds).toBeGreaterThan(0)
    expect(details.playbackUrls?.hls).toContain('.m3u8')
    expect(details.errorMessage).toBeNull()
  })

  it('generates short-lived signed playback token with manifest and iframe URLs', async () => {
    const creds = await generateSignedPlaybackToken({
      providerVideoId: 'video-uid-abc',
      tenantId: mockTenantId,
      userId: mockUserId,
      courseId: mockCourseId,
      lessonId: mockLessonId,
      expiresInSeconds: 1800,
      downloadable: false,
    })

    expect(creds.providerVideoId).toBe('video-uid-abc')
    expect(creds.token).toBeDefined()
    expect(creds.manifestUrl).toContain(creds.token)
    expect(creds.manifestUrl).toContain('manifest/video.m3u8')
    expect(creds.iframeUrl).toContain(creds.token)
    expect(creds.expiresAt).toBeDefined()

    // Validate that expiration is roughly 1800 seconds in the future
    const expMs = new Date(creds.expiresAt).getTime()
    const nowMs = Date.now()
    expect(expMs).toBeGreaterThan(nowMs + 1700 * 1000)
    expect(expMs).toBeLessThanOrEqual(nowMs + 1900 * 1000)
  })

  it('generates privacy-conscious watermark without leaking raw student email or IP', () => {
    const studentEmail = 'student.private@example.com'
    const studentIp = '198.51.100.42'

    const watermark = generateSessionWatermark(mockUserId, mockTenantId)

    expect(watermark).toBeDefined()
    expect(watermark.startsWith('ID: ')).toBe(true)
    expect(watermark).not.toContain(studentEmail)
    expect(watermark).not.toContain(studentIp)
    expect(watermark).not.toContain('@')

    // Deterministic for same inputs
    const watermark2 = generateSessionWatermark(mockUserId, mockTenantId)
    expect(watermark).toBe(watermark2)

    // Distinct for different users
    const watermarkOther = generateSessionWatermark('other-user-999', mockTenantId)
    expect(watermark).not.toBe(watermarkOther)
  })

  it('guarantees master provider tokens are never exposed in playback credentials', async () => {
    const creds = await generateSignedPlaybackToken({
      providerVideoId: 'video-secret-123',
      tenantId: mockTenantId,
      userId: mockUserId,
      courseId: mockCourseId,
      lessonId: mockLessonId,
    })

    const serialized = JSON.stringify(creds)
    expect(serialized).not.toContain('mock-cf-api-token')
    expect(serialized).not.toContain('bearer')
    expect(serialized).not.toContain('Authorization')
  })
})
