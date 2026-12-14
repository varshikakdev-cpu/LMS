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

describe('Milestone 11 — Campaign Delivery & Unsubscribe', () => {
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

  it('GET /api/marketing/unsubscribe records opt-out for valid token and rejects invalid token', async () => {
    const settingsStore = new Map<string, unknown>()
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
            }),
          }),
          upsert: async (row: { setting_key: string; setting_value: unknown }) => {
            settingsStore.set(row.setting_key, row.setting_value)
            return { error: null }
          },
        }
      }
      return {}
    })

    const { createUnsubscribeToken } = await import('@/lib/marketing/unsubscribe-token')
    const { GET } = await import('@/app/api/marketing/unsubscribe/route')

    const badReq = new NextRequest('https://hottn.com/api/marketing/unsubscribe?token=invalid')
    const badRes = await GET(badReq)
    expect(badRes.status).toBe(400)

    const validToken = createUnsubscribeToken('tenant-1', 'optout@example.com')
    const goodReq = new NextRequest(
      `https://hottn.com/api/marketing/unsubscribe?token=${encodeURIComponent(validToken)}`,
    )
    const goodRes = await GET(goodReq)
    expect(goodRes.status).toBe(200)
    expect(settingsStore.get('campaign_unsubscribes')).toMatchObject({
      emails: ['optout@example.com'],
    })
  })

  it('excludes unsubscribed leads, sends idempotent email campaign, and logs delivery', async () => {
    const settingsStore = new Map<string, unknown>([
      ['campaign_unsubscribes', { emails: ['optout@example.com'] }],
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
    expect(preview.totalMatched).toBe(2)
    expect(preview.unsubscribedExcluded).toBe(1)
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

    // Replay with same idempotencyKey must not send again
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
