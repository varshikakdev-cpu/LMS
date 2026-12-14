import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockAdminFrom = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: mockAdminFrom }),
}))

describe('Milestone 12.1 — Operational Closure Regression Gates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('REL-121-01: never retains stale commitSha across deployments and rejects unidentified strict builds', async () => {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore — JS helper module
    const { buildDeploymentMetadata } = await import('@/scripts/write-build-meta.mjs')

    const sha1 = 'a'.repeat(40)
    const sha2 = 'b'.repeat(40)

    const build1 = buildDeploymentMetadata({
      env: { DEPLOY_COMMIT_SHA: sha1 },
      disableGit: true,
      strict: true,
      now: new Date('2026-12-14T06:00:00.000Z'),
    })
    expect(build1.commitSha).toBe(sha1)
    expect(build1.deploymentId).toBe('aaaaaaaa-20261214060000')

    const build2 = buildDeploymentMetadata({
      env: { DEPLOY_COMMIT_SHA: sha2 },
      disableGit: true,
      strict: true,
      now: new Date('2026-12-14T06:05:00.000Z'),
    })
    expect(build2.commitSha).toBe(sha2)
    expect(build2.commitSha).not.toBe(build1.commitSha)
    expect(build2.deploymentId).toBe('bbbbbbbb-20261214060500')

    // Unidentified strict build without DEPLOY_COMMIT_SHA and without .git must fail
    expect(() =>
      buildDeploymentMetadata({
        env: {},
        disableGit: true,
        strict: true,
      }),
    ).toThrow(/Unidentified production build rejected/)

    // Short SHA must be rejected
    expect(() =>
      buildDeploymentMetadata({
        env: { DEPLOY_COMMIT_SHA: '417f48af' },
        disableGit: true,
        strict: true,
      }),
    ).toThrow(/expected 40-char hex Git SHA/)
  })

  it('CMP-121-01: prevents out-of-order Resend events from downgrading bounced status and rejects untrusted tenant tags', async () => {
    const rawSecret = Buffer.from('test-webhook-secret-m121').toString('base64')
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${rawSecret}`
    const tenantUuid = '00000000-0000-4000-8000-000000000002'

    const { buildCampaignLogSettingKey } = await import('@/lib/marketing/unsubscribe-token')
    const store = new Map<string, unknown>([
      [buildCampaignLogSettingKey('camp-valid'), { id: 'camp-valid' }],
      ['camp_msg_msg_ooo', { emailId: 'msg_ooo', campaignId: 'camp-valid', status: 'bounced' }],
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

    const makeSignedReq = (bodyObj: unknown, id: string) => {
      const body = JSON.stringify(bodyObj)
      const ts = String(Math.floor(Date.now() / 1000))
      const sig = createHmac('sha256', Buffer.from(rawSecret, 'base64'))
        .update(`${id}.${ts}.${body}`)
        .digest('base64')
      return new NextRequest('https://hottn.com/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'svix-id': id,
          'svix-timestamp': ts,
          'svix-signature': `v1,${sig}`,
        },
        body,
      })
    }

    // 1. Out-of-order email.delivered after email.bounced must NOT downgrade bounced status
    const oooRes = await POST(
      makeSignedReq(
        {
          type: 'email.delivered',
          data: {
            email_id: 'msg_ooo',
            to: ['user@example.com'],
            tags: [
              { name: 'tenant_id', value: tenantUuid },
              { name: 'campaign_id', value: 'camp-valid' },
            ],
          },
        },
        'svix_1',
      ),
    )
    expect(oooRes.status).toBe(200)
    expect(store.get('camp_msg_msg_ooo')).toMatchObject({ status: 'bounced' })

    // 2. Forged/untrusted campaign_id under wrong tenant must be rejected with 403
    const forgedRes = await POST(
      makeSignedReq(
        {
          type: 'email.delivered',
          data: {
            email_id: 'msg_forged',
            to: ['user@example.com'],
            tags: [
              { name: 'tenant_id', value: tenantUuid },
              { name: 'campaign_id', value: 'camp-other-tenant' },
            ],
          },
        },
        'svix_2',
      ),
    )
    expect(forgedRes.status).toBe(403)

    delete process.env.RESEND_WEBHOOK_SECRET
  })
})
