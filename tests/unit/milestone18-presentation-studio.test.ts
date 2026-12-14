import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  buildFallbackPresentationDeck,
  formatPresentationDeckAsMarkdown,
  presentationDeckSchema,
} from '@/lib/ai/presentation-deck'

const mockGetCurrentUserId = vi.fn()
const mockGetCurrentTenantId = vi.fn()
const mockGetActiveMemberRole = vi.fn()

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentUserId: () => mockGetCurrentUserId(),
  getCurrentTenantId: () => mockGetCurrentTenantId(),
}))

vi.mock('@/lib/supabase/get-user-role', () => ({
  getActiveMemberRole: () => mockGetActiveMemberRole(),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

describe('Milestone 18 — AI Educational Video & Presentation Studio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('builds a schema-valid fallback presentation deck and formats clean markdown', () => {
    const deck = buildFallbackPresentationDeck({
      topic: 'Linear Algebra',
      audience: 'First-Year Engineering Students',
      language: 'en',
      slideCount: 5,
    })

    const parsed = presentationDeckSchema.safeParse(deck)
    expect(parsed.success).toBe(true)
    expect(deck.slides).toHaveLength(5)
    expect(deck.slides[0].slideNumber).toBe(1)

    const markdown = formatPresentationDeckAsMarkdown(deck)
    expect(markdown).toContain('# Linear Algebra')
    expect(markdown).toContain('## Slide 1:')
    expect(markdown).toContain('**Visual Cue:**')
    expect(markdown).toContain('> **Narrator Script:**')
  })

  it('blocks student or unauthenticated callers from generating or saving presentations', async () => {
    mockGetCurrentUserId.mockResolvedValueOnce('student-1')
    mockGetCurrentTenantId.mockResolvedValueOnce('tenant-1')
    mockGetActiveMemberRole.mockResolvedValueOnce('student')

    const { generatePresentationDeckAction, savePresentationToLessonAction } = await import(
      '@/app/actions/teacher/ai-presentation'
    )

    const genRes = await generatePresentationDeckAction({ topic: 'Physics' })
    expect(genRes.ok).toBe(false)
    expect(genRes.error).toMatch(/unauthorized/i)

    mockGetCurrentUserId.mockResolvedValueOnce(null)
    mockGetCurrentTenantId.mockResolvedValueOnce(null)
    mockGetActiveMemberRole.mockResolvedValueOnce(null)

    const deck = buildFallbackPresentationDeck({
      topic: 'Physics',
      audience: 'Students',
      language: 'en',
      slideCount: 4,
    })
    const saveRes = await savePresentationToLessonAction({
      courseId: 1,
      lessonId: 1,
      deck,
    })
    expect(saveRes.ok).toBe(false)
    expect(saveRes.error).toMatch(/unauthorized/i)
  })
})
