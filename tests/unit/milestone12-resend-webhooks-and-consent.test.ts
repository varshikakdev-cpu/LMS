import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockGetCurrentTenantId = vi.fn()
const mockRateLimitCheck = vi.fn()
const mockAdminFrom = vi.fn()

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentTenantId: mockGetCurrentTenantId,
}))
vi.mock('@/lib/rate-limit', () => ({
  rateLimit: () => ({ check: mockRateLimitCheck }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: mockAdminFrom }),
}))

describe('Milestone 12 — Resend Webhooks & Public Lead Consent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentTenantId.mockResolvedValue('tenant-1')
    mockRateLimitCheck.mockResolvedValue(undefined)
  })

  it('verifies Svix/Resend webhook signatures and rejects stale or invalid signatures', async () => {
    const { verifyResendWebhookSignature } = await import('@/lib/email/resend-webhook')
    const rawSecret = Buffer.from('super-secret-resend-key').toString('base64')
    const secret = `whsec_${rawSecret}`
    const svixId = 'msg_123'
    const now = 1_700_000_000
    const rawBody = JSON.stringify({ type: 'email.delivered', data: { email_id: 'e1' } })
    const sig = createHmac('sha256', Buffer.from(rawSecret, 'base64'))
      .update(`${svixId}.${now}.${rawBody}`)
      .digest('base64')

    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp: String(now),
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: now + 30,
      }),
    ).toBe(true)

    // Stale timestamp (> 300s) rejected
    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp: String(now),
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: now + 600,
      }),
    ).toBe(false)

    // Tampered body rejected
    expect(
      verifyResendWebhookSignature({
        rawBody: `${rawBody} `,
        svixId,
        svixTimestamp: String(now),
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: now + 30,
      }),
    ).toBe(false)
  })

  it('POST /api/webhooks/resend auto-suppresses bounced recipients and records canonical message status', async () => {
    const rawSecret = Buffer.from('test-webhook-secret-123').toString('base64')
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${rawSecret}`
    const tenantUuid = '00000000-0000-4000-8000-000000000001'

    const { buildCampaignLogSettingKey, buildUnsubscribeSettingKey } = await import(
      '@/lib/marketing/unsubscribe-token'
    )
    const store = new Map<string, unknown>([
      [buildCampaignLogSettingKey('camp-1'), { id: 'camp-1', subject: 'Test' }],
    ])
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'tenant_settings') {
        return {
          select: () => ({
            eq: () => ({
              eq: (_col: string, key: string) => ({
                maybeSingle: async () => ({
                  data: store.has(key) ? { setting_value: store.get(key) } : null,
                }),
              }),
            }),
          }),
          upsert: async (row: { setting_key: string; setting_value: unknown }) => {
            store.set(row.setting_key, row.setting_value)
            return { error: null }
          },
        }
      }
      return {}
    })

    const { POST } = await import('@/app/api/webhooks/resend/route')

    const payload = JSON.stringify({
      type: 'email.bounced',
      created_at: '2026-12-14T06:00:00.000Z',
      data: {
        email_id: 'resend_abc',
        to: ['BouncedUser@Example.com'],
        tags: [
          { name: 'tenant_id', value: tenantUuid },
          { name: 'campaign_id', value: 'camp-1' },
        ],
      },
    })

    const svixId = 'msg_bounce_1'
    const ts = String(Math.floor(Date.now() / 1000))
    const sig = createHmac('sha256', Buffer.from(rawSecret, 'base64'))
      .update(`${svixId}.${ts}.${payload}`)
      .digest('base64')

    const req = new NextRequest('https://hottn.com/api/webhooks/resend', {
      method: 'POST',
      headers: {
        'svix-id': svixId,
        'svix-timestamp': ts,
        'svix-signature': `v1,${sig}`,
      },
      body: payload,
    })

    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(store.get(buildUnsubscribeSettingKey('bounceduser@example.com'))).toMatchObject({
      email: 'bounceduser@example.com',
      reason: 'hard_bounce',
    })
    expect(store.get('camp_msg_resend_abc')).toMatchObject({
      emailId: 'resend_abc',
      campaignId: 'camp-1',
      status: 'bounced',
    })

    delete process.env.RESEND_WEBHOOK_SECRET
  })

  it('POST /api/leads records explicit marketing consent only when marketingOptIn is true', async () => {
    const store = new Map<string, unknown>()
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'education_leads') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                neq: () => ({
                  order: () => ({
                    limit: () => ({ maybeSingle: async () => ({ data: null }) }),
                  }),
                }),
              }),
            }),
          }),
          insert: async () => ({ error: null }),
        }
      }
      if (table === 'tenant_settings') {
        return {
          upsert: async (row: { setting_key: string; setting_value: unknown }) => {
            store.set(row.setting_key, row.setting_value)
            return { error: null }
          },
        }
      }
      return {}
    })

    const { POST } = await import('@/app/api/leads/route')
    const { buildConsentSettingKey } = await import('@/lib/marketing/unsubscribe-token')

    // Without marketingOptIn: no consent record written
    const resNoOptIn = await POST(
      new NextRequest('https://hottn.com/api/leads', {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'No Opt In',
          email: 'noopt@example.com',
        }),
      }),
    )
    expect(resNoOptIn.status).toBe(201)
    expect(store.has(buildConsentSettingKey('noopt@example.com'))).toBe(false)

    // With marketingOptIn: consent record written
    const resWithOptIn = await POST(
      new NextRequest('https://hottn.com/api/leads', {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'Opt In User',
          email: 'optin@example.com',
          marketingOptIn: true,
        }),
      }),
    )
    expect(resWithOptIn.status).toBe(201)
    expect(store.get(buildConsentSettingKey('optin@example.com'))).toMatchObject({
      email: 'optin@example.com',
      consented: true,
      source: 'public_enquiry_form',
    })
  })
})
