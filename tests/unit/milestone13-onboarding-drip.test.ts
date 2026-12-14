import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockSendEmail = vi.fn()
const mockVerifyAdminAccess = vi.fn()
const mockAdminFrom = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/email/send', () => ({
  sendEmail: mockSendEmail,
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: mockAdminFrom }),
  verifyAdminAccess: mockVerifyAdminAccess,
}))

describe('Milestone 13 — Automated Cohort Onboarding Drip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSendEmail.mockResolvedValue(true)
    mockVerifyAdminAccess.mockResolvedValue({ userId: 'admin-1', tenantId: 'tenant-1' })
  })

  it('rejects unauthenticated cron calls on GET /api/cron/onboarding-drip', async () => {
    process.env.CRON_SECRET = 'cron-secret-123'
    const { GET } = await import('@/app/api/cron/onboarding-drip/route')

    const noAuth = await GET(new NextRequest('https://hottn.com/api/cron/onboarding-drip'))
    expect(noAuth.status).toBe(401)

    const badAuth = await GET(
      new NextRequest('https://hottn.com/api/cron/onboarding-drip', {
        headers: { authorization: 'Bearer wrong' },
      }),
    )
    expect(badAuth.status).toBe(401)

    delete process.env.CRON_SECRET
  })

  it('sends Day 3 drip once, skips opted-out members, and never double-sends on retry', async () => {
    const {
      DEFAULT_ONBOARDING_DRIP_CONFIG,
      ONBOARDING_DRIP_SETTING_KEY,
      runCohortOnboardingDrip,
    } = await import('@/lib/onboarding/drip-service')
    const { buildUnsubscribeSettingKey } = await import('@/lib/marketing/unsubscribe-token')

    const now = new Date('2026-12-14T12:00:00.000Z')
    const threeDaysAgo = new Date('2026-12-11T10:00:00.000Z').toISOString()

    const store = new Map<string, unknown>([
      [
        ONBOARDING_DRIP_SETTING_KEY,
        { ...DEFAULT_ONBOARDING_DRIP_CONFIG, enabled: true },
      ],
      [buildUnsubscribeSettingKey('optedout@example.com'), { email: 'optedout@example.com' }],
    ])

    const mockAdmin = {
      from: (table: string) => {
        if (table === 'tenant_settings') {
          return {
            select: () => ({
              eq: (_col: string, val: string) => {
                if (val === ONBOARDING_DRIP_SETTING_KEY) {
                  return {
                    limit: async () => ({
                      data: [{ tenant_id: 'tenant-1', setting_value: store.get(ONBOARDING_DRIP_SETTING_KEY) }],
                      error: null,
                    }),
                  }
                }
                return {
                  in: (_c: string, keys: string[]) => ({
                    data: keys
                      .filter((k) => store.has(k))
                      .map((k) => ({ setting_key: k })),
                  }),
                }
              },
            }),
            upsert: async (row: { setting_key: string; setting_value: unknown }) => {
              store.set(row.setting_key, row.setting_value)
              return { error: null }
            },
          }
        }
        if (table === 'tenants') {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: { name: 'Python Academy' } }) }),
            }),
          }
        }
        if (table === 'tenant_cohort_members') {
          return {
            select: () => ({
              eq: () => ({
                limit: async () => ({
                  data: [
                    {
                      cohort_id: 'cohort-1',
                      user_id: 'user-1',
                      added_at: threeDaysAgo,
                      profile: { full_name: 'Karthik', email: 'karthik@example.com' },
                    },
                    {
                      cohort_id: 'cohort-1',
                      user_id: 'user-2',
                      added_at: threeDaysAgo,
                      profile: { full_name: 'Opted Out', email: 'optedout@example.com' },
                    },
                  ],
                }),
              }),
            }),
          }
        }
        return {}
      },
    }

    const firstRun = await runCohortOnboardingDrip(mockAdmin, now)
    expect(firstRun).toEqual({
      tenantsProcessed: 1,
      emailsSent: 1,
      emailsSkipped: 1,
      errors: [],
    })
    expect(mockSendEmail).toHaveBeenCalledTimes(1)
    expect(mockSendEmail.mock.calls[0][0].to).toBe('karthik@example.com')
    expect(mockSendEmail.mock.calls[0][0].subject).toContain('Python Academy')

    // Second run on same day must be idempotent (0 new emails sent)
    const secondRun = await runCohortOnboardingDrip(mockAdmin, now)
    expect(secondRun).toEqual({
      tenantsProcessed: 1,
      emailsSent: 0,
      emailsSkipped: 2,
      errors: [],
    })
    expect(mockSendEmail).toHaveBeenCalledTimes(1)
  })

  it('rejects non-admin callers on saveOnboardingDripConfigAction', async () => {
    mockVerifyAdminAccess.mockRejectedValue(new Error('Unauthorized'))
    const { saveOnboardingDripConfigAction } = await import('@/app/actions/admin/onboarding-drip')
    const { DEFAULT_ONBOARDING_DRIP_CONFIG } = await import('@/lib/onboarding/drip-service')

    const res = await saveOnboardingDripConfigAction(DEFAULT_ONBOARDING_DRIP_CONFIG)
    expect(res).toEqual({ ok: false, error: 'Unauthorized' })
  })
})
