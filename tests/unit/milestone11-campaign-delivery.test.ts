import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockGetCurrentUserId = vi.fn()
const mockGetCurrentTenantId = vi.fn()
const mockGetActiveMemberRole = vi.fn()
const mockGetCurrentTenant = vi.fn()
const mockSendEmail = vi.fn()
const mockGetMailerStatus = vi.fn()
const mockAdminFrom = vi.fn()

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentUserId: mockGetCurrentUserId,
  getCurrentTenantId: mockGetCurrentTenantId,
  getCurrentTenant: mockGetCurrentTenant,
}))
vi.mock('@/lib/supabase/get-user-role', () => ({
  getActiveMemberRole: mockGetActiveMemberRole,
}))
vi.mock('@/lib/email/send', () => ({
  sendEmail: mockSendEmail,
}))
vi.mock('@/lib/email/status', () => ({
  getMailerStatus: mockGetMailerStatus,
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: mockAdminFrom }),
}))

describe('Milestone 11 & 11.1 — Campaign Consent, Unsubscribe & Atomic Logs', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUserId.mockResolvedValue('admin-1')
    mockGetCurrentTenantId.mockResolvedValue('tenant-1')
    mockGetActiveMemberRole.mockResolvedValue('admin')
    mockGetCurrentTenant.mockResolvedValue({ id: 'tenant-1', name: 'HOTTN Academy', slug: 'hottn' })
    mockGetMailerStatus.mockReturnValue({
      configured: true,
      domain: 'hottn.com',
      from: 'HOTTN <hello@hottn.com>',
    })
    mockSendEmail.mockResolvedValue(true)
  })

  it('creates and verifies HMAC unsubscribe tokens and rejects tampered tokens', async () => {
    const { createUnsubscribeToken, verifyUnsubscribeToken } = await import(
      '@/lib/marketing/unsubscribe-token'
    )
    const token = createUnsubscribeToken('tenant-1', 'Alice@Example.com')
    expect(verifyUnsubscribeToken(token)).toEqual({
      tenantId: 'tenant-1',
      email: 'alice@example.com',
    })

    const tampered = `${token.slice(0, -3)}xxx`
    expect(verifyUnsubscribeToken(tampered)).toBeNull()
  })

  it('CMP-111-02: GET /api/marketing/unsubscribe renders confirmation without mutating; POST records atomic opt-out', async () => {
    const settingsStore = new Map<string, unknown>()
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'tenant_settings') {
        return {
          upsert: async (row: { setting_key: string; setting_value: unknown }) => {
            settingsStore.set(row.setting_key, row.setting_value)
            return { error: null }
          },
        }
      }
      return {}
    })

    const { buildUnsubscribeSettingKey, createUnsubscribeToken } = await import(
      '@/lib/marketing/unsubscribe-token'
    )
    const { GET, POST } = await import('@/app/api/marketing/unsubscribe/route')

    const badReq = new NextRequest('https://hottn.com/api/marketing/unsubscribe?token=invalid')
    expect((await GET(badReq)).status).toBe(400)
    expect((await POST(badReq)).status).toBe(400)

    const validToken = createUnsubscribeToken('tenant-1', 'optout@example.com')
    const getReq = new NextRequest(
      `https://hottn.com/api/marketing/unsubscribe?token=${encodeURIComponent(validToken)}`,
    )
    const getRes = await GET(getReq)
    expect(getRes.status).toBe(200)
    // GET must NOT mutate opt-out state (scanner-safe)
    expect(settingsStore.size).toBe(0)

    const postReq = new NextRequest(
      `https://hottn.com/api/marketing/unsubscribe?token=${encodeURIComponent(validToken)}`,
      { method: 'POST' },
    )
    const postRes = await POST(postReq)
    expect(postRes.status).toBe(200)
    expect(settingsStore.get(buildUnsubscribeSettingKey('optout@example.com'))).toMatchObject({
      email: 'optout@example.com',
    })
  })

  it('CMP-111-01 & CMP-111-03: excludes unconsented and unsubscribed leads, sends idempotent email, and logs atomically', async () => {
    const { buildConsentSettingKey, buildUnsubscribeSettingKey } = await import(
      '@/lib/marketing/unsubscribe-token'
    )
    const settingsStore = new Map<string, unknown>([
      [buildUnsubscribeSettingKey('optout@example.com'), { email: 'optout@example.com' }],
      [buildConsentSettingKey('priya@example.com'), { email: 'priya@example.com', consented: true }],
    ])

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'tenant_settings') {
        return {
          select: () => ({
            eq: () => ({
              eq: (_col: string, key: string) => ({
                maybeSingle: async () => ({
                  data: settingsStore.has(key) ? { setting_value: settingsStore.get(key) } : null,
                }),
              }),
              in: (_col: string, keys: string[]) => ({
                data: keys
                  .filter((k) => settingsStore.has(k))
                  .map((k) => ({ setting_key: k, setting_value: settingsStore.get(k) })),
              }),
              like: (_col: string, prefix: string) => ({
                order: () => ({
                  limit: async () => ({
                    data: Array.from(settingsStore.entries())
                      .filter(([k]) => k.startsWith(prefix.replace('%', '')))
                      .map(([setting_key, setting_value]) => ({ setting_key, setting_value })),
                  }),
                }),
              }),
            }),
          }),
          upsert: async (row: { setting_key: string; setting_value: unknown }) => {
            settingsStore.set(row.setting_key, row.setting_value)
            return { error: null }
          },
        }
      }
      if (table === 'education_leads') {
        return {
          select: () => ({
            eq: () => ({
              neq: () => ({
                limit: async () => ({
                  data: [
                    { full_name: 'Opt Out', email: 'optout@example.com', phone: null, stage: 'new_enquiry' },
                    { full_name: 'No Consent', email: 'noconsent@example.com', phone: null, stage: 'new_enquiry' },
                    { full_name: 'Priya', email: 'priya@example.com', phone: '+91 9876543210', stage: 'interested' },
                  ],
                }),
              }),
            }),
          }),
        }
      }
      return {}
    })

    const { getCampaignAudienceAndLogs, sendApprovedEmailCampaign } = await import(
      '@/app/actions/admin/campaign-delivery'
    )

    const preview = await getCampaignAudienceAndLogs('all_active_leads', 'Join Python Batch!')
    expect(preview.totalMatched).toBe(3)
    expect(preview.unsubscribedExcluded).toBe(1)
    expect(preview.consentMissingExcluded).toBe(1)
    expect(preview.eligibleEmailCount).toBe(1)
    expect(preview.whatsappLinks[0]?.waUrl).toContain('https://wa.me/919876543210')

    const first = await sendApprovedEmailCampaign({
      segment: 'all_active_leads',
      subject: 'Python Bootcamp Open',
      body: 'Enroll now for the 30-day Python cohort.',
      idempotencyKey: 'camp-m11-test-1',
    })
    expect(first).toEqual({ ok: true, recipientCount: 1, acceptedCount: 1, failedCount: 0 })
    expect(mockSendEmail).toHaveBeenCalledTimes(1)
    expect(mockSendEmail.mock.calls[0][0].to).toBe('priya@example.com')
    expect(mockSendEmail.mock.calls[0][0].html).toContain('/api/marketing/unsubscribe?token=')

    const replay = await sendApprovedEmailCampaign({
      segment: 'all_active_leads',
      subject: 'Python Bootcamp Open',
      body: 'Enroll now for the 30-day Python cohort.',
      idempotencyKey: 'camp-m11-test-1',
    })
    expect(replay).toEqual(first)
    expect(mockSendEmail).toHaveBeenCalledTimes(1)
  })

  it('blocks non-admin callers from campaign delivery', async () => {
    mockGetActiveMemberRole.mockResolvedValue('teacher')
    const { sendApprovedEmailCampaign } = await import('@/app/actions/admin/campaign-delivery')
    await expect(
      sendApprovedEmailCampaign({
        segment: 'all_active_leads',
        subject: 'Hello',
        body: 'Test campaign message body',
        idempotencyKey: 'camp-unauth',
      }),
    ).rejects.toThrow(/Unauthorized/)
  })
})
