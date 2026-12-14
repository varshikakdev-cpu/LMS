import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetApiAuthContext = vi.fn()
const mockHasCourseAccess = vi.fn()
const mockEvaluatePolicy = vi.fn()
const mockReserveBudget = vi.fn()
const mockSettleBudget = vi.fn()
const mockReleaseBudget = vi.fn()
const mockGetModelForFeature = vi.fn()
const mockGenerateText = vi.fn()

vi.mock('@/lib/supabase/api-auth', () => ({
  getApiAuthContext: mockGetApiAuthContext,
}))

vi.mock('@/lib/services/course-access', () => ({
  hasCourseAccess: mockHasCourseAccess,
}))

vi.mock('@/lib/ai/governance/policy-engine', () => ({
  evaluateAiGovernancePolicy: mockEvaluatePolicy,
  recordGovernanceAuditEvent: vi.fn(),
}))

vi.mock('@/lib/ai/budget/budget-engine', () => ({
  estimateMicroUsdCost: () => 100,
  reserveAiBudget: mockReserveBudget,
  settleAiBudget: mockSettleBudget,
  releaseAiBudget: mockReleaseBudget,
}))

vi.mock('@/lib/ai/tenant-ai', () => ({
  createTenantAi: () => ({
    getModelForFeature: mockGetModelForFeature,
  }),
}))

vi.mock('ai', () => ({
  generateText: mockGenerateText,
}))

vi.mock('@/lib/rate-limit', () => ({
  AI_CHAT_TURNS_PER_MINUTE: 20,
  aiChatLimiter: { check: async () => undefined },
}))

describe('Milestone 8 Personal AI Tutor (M8-B)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.MAKT_ARISTOTLE_OFFLINE_SIMULATION
    mockEvaluatePolicy.mockResolvedValue({ allowed: true })
    mockReserveBudget.mockResolvedValue({ allowed: true, reservationId: 'res-1' })
  })

  it('includes explicit Tamil, Spanish, and English directives with safety floor', async () => {
    const { buildModePromptDirective } = await import('@/lib/ai/aristotle-modes')
    expect(buildModePromptDirective({ mode: 'tutor_assistance', locale: 'ta' })).toContain('Tamil')
    expect(buildModePromptDirective({ mode: 'tutor_assistance', locale: 'es' })).toContain('Spanish')
    expect(buildModePromptDirective({ mode: 'tutor_assistance', locale: 'en' })).toContain('English')
    expect(buildModePromptDirective({ mode: 'tutor_assistance', locale: 'en' })).toContain('age-appropriate')
  })

  it('blocks all course-bound tutor modes on active unsubmitted exam pages', async () => {
    mockHasCourseAccess.mockResolvedValue(true)
    const mockSupabase = {
      from: (table: string) => {
        if (table === 'exams') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: async () => ({ data: [{ exam_id: 5 }] }),
                  }),
                }),
              }),
            }),
          }
        }
        return {
          select: () => ({
            in: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: { submission_id: 1, exam_id: 5, score: null } }),
                    }),
                  }),
                }),
              }),
            }),
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null }),
                }),
              }),
            }),
          }),
        }
      },
    }

    const { authorizeAristotleMode } = await import('@/lib/ai/aristotle-modes')
    const res = await authorizeAristotleMode({
      supabase: mockSupabase as never,
      tenantId: 'tenant-1',
      userId: 'student-1',
      courseId: 10,
      mode: 'tutor_assistance',
      query: 'Help me understand question 2',
      contextPage: '/en/dashboard/student/courses/10/exams/5',
    })

    expect(res.allowed).toBe(false)
    expect(res.reason).toContain('disabled during active unsubmitted examinations')
  })

  it('rejects unauthenticated callers on POST /api/aristotle/tutor', async () => {
    mockGetApiAuthContext.mockResolvedValue(null)
    const { POST } = await import('@/app/api/aristotle/tutor/route')
    const res = await POST(
      new Request('http://localhost/api/aristotle/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: 1, query: 'Explain this lesson' }),
      }),
    )
    expect(res.status).toBe(401)
  })

  it('rejects requests when course tutor is disabled by teacher', async () => {
    mockHasCourseAccess.mockResolvedValue(true)
    mockGetApiAuthContext.mockResolvedValue({
      user: { id: 'student-1' },
      tenantId: 'tenant-1',
      supabase: {
        from: (table: string) => {
          if (table === 'exams') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      limit: async () => ({ data: [] }),
                    }),
                  }),
                }),
              }),
            }
          }
          if (table === 'course_ai_tutors') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: { enabled: false } }),
                  }),
                }),
              }),
            }
          }
          return {}
        },
      },
    })

    const { POST } = await import('@/app/api/aristotle/tutor/route')
    const res = await POST(
      new Request('http://localhost/api/aristotle/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: 1, query: 'Explain this lesson' }),
      }),
    )
    expect(res.status).toBe(403)
  })

  it('grounds authorized lesson content via TenantAiTutorAdapter and persists session', async () => {
    mockHasCourseAccess.mockResolvedValue(true)
    const msgInsertSpy = vi.fn().mockResolvedValue({ error: null })
    mockGetModelForFeature.mockResolvedValue({
      providerId: 'google',
      modelId: 'gemini-2.5-flash',
      model: {},
    })
    mockGenerateText.mockImplementation(async (args: { system: string }) => ({
      text: args.system.includes('Loops in Python')
        ? 'Grounded answer using 1 chunk(s)'
        : 'Missing lesson context',
      usage: { inputTokens: 50, outputTokens: 20 },
    }))

    mockGetApiAuthContext.mockResolvedValue({
      user: { id: 'student-1' },
      tenantId: 'tenant-1',
      supabase: {
        rpc: async () => ({ data: [], error: null }),
        from: (table: string) => {
          if (table === 'exams') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      limit: async () => ({ data: [] }),
                    }),
                  }),
                }),
              }),
            }
          }
          if (table === 'course_ai_tutors') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { enabled: true, persona: 'Helpful', teaching_approach: 'Socratic', boundaries: '' },
                    }),
                  }),
                }),
              }),
            }
          }
          if (table === 'lessons') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      eq: () => ({
                        maybeSingle: async () => ({
                          data: {
                            id: 7,
                            title: 'Loops in Python',
                            description: 'For and while loops',
                            content: 'A for loop iterates over a sequence.',
                            sequence: 2,
                          },
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }
          }
          if (table === 'aristotle_sessions') {
            return {
              insert: () => ({
                select: () => ({
                  single: async () => ({ data: { session_id: 'sess-123' }, error: null }),
                }),
              }),
            }
          }
          if (table === 'aristotle_messages') {
            return { insert: msgInsertSpy }
          }
          if (table === 'rag_knowledge_documents') {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      limit: async () => ({ data: [] }),
                    }),
                  }),
                }),
              }),
            }
          }
          return {}
        },
      },
    })

    const { POST } = await import('@/app/api/aristotle/tutor/route')
    const res = await POST(
      new Request('http://localhost/api/aristotle/tutor', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          courseId: 1,
          query: 'Explain loops in Tamil',
          locale: 'ta',
          contextPage: '/ta/dashboard/student/courses/1/lessons/7',
        }),
      }),
    )

    const json = (await res.json()) as { text?: string; sessionId?: string; citations?: unknown[]; error?: string }
    expect(res.status, json.error).toBe(200)
    expect(json.text).toContain('Grounded answer using 1 chunk(s)')
    expect(json.sessionId).toBe('sess-123')
    expect(json.citations?.length).toBe(1)
    expect(msgInsertSpy).toHaveBeenCalled()
  })
})
