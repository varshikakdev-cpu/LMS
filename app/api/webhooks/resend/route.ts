import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  extractTagValue,
  mapResendEventToStatus,
  shouldTransitionMessageStatus,
  verifyResendWebhookSignature,
  type CanonicalMessageStatus,
  type ResendWebhookEvent,
} from '@/lib/email/resend-webhook'
import {
  buildCampaignLogSettingKey,
  buildUnsubscribeSettingKey,
  normalizeMarketingEmail,
} from '@/lib/marketing/unsubscribe-token'

export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim()
  if (!secret) {
    return NextResponse.json({ error: 'Resend webhook secret not configured' }, { status: 503 })
  }

  const rawBody = await req.text()
  const verified = verifyResendWebhookSignature({
    rawBody,
    svixId: req.headers.get('svix-id'),
    svixTimestamp: req.headers.get('svix-timestamp'),
    svixSignature: req.headers.get('svix-signature'),
    secret,
  })

  if (!verified) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 })
  }

  let event: ResendWebhookEvent
  try {
    event = JSON.parse(rawBody) as ResendWebhookEvent
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  const tenantId = extractTagValue(event.data?.tags, 'tenant_id')
  const campaignId = extractTagValue(event.data?.tags, 'campaign_id')
  const recipients = Array.isArray(event.data?.to) ? event.data.to : []

  if (!tenantId || !UUID_RE.test(tenantId)) {
    return NextResponse.json({ ok: true, ignored: true }, { status: 200 })
  }

  const admin = createAdminClient()

  // Verify campaign attribution belongs to tenant_id when campaign_id tag is present
  if (campaignId && typeof admin.from === 'function') {
    const table = admin.from('tenant_settings')
    if (typeof table?.select === 'function') {
      const { data: campaignLog } = await table
        .select('setting_key')
        .eq('tenant_id', tenantId)
        .eq('setting_key', buildCampaignLogSettingKey(campaignId))
        .maybeSingle()
      if (!campaignLog) {
        return NextResponse.json({ error: 'Untrusted campaign tenant attribution' }, { status: 403 })
      }
    }
  }

  // Auto-suppress hard-bounced or spam-complained addresses atomically
  if (event.type === 'email.bounced' || event.type === 'email.complained') {
    const reason = event.type === 'email.bounced' ? 'hard_bounce' : 'spam_complaint'
    for (const rawEmail of recipients) {
      if (typeof rawEmail !== 'string' || !rawEmail.includes('@')) continue
      const normalized = normalizeMarketingEmail(rawEmail)
      await admin.from('tenant_settings').upsert(
        {
          tenant_id: tenantId,
          setting_key: buildUnsubscribeSettingKey(normalized),
          setting_value: {
            email: normalized,
            reason,
            unsubscribedAt: new Date().toISOString(),
          },
        },
        { onConflict: 'tenant_id,setting_key' },
      )
    }
  }

  // Canonical per-message status with monotonic precedence (prevents out-of-order / duplicate inflation)
  const nextStatus = mapResendEventToStatus(event.type)
  if (nextStatus) {
    const emailId = event.data?.email_id || `${Date.now()}`
    const msgKey = `camp_msg_${emailId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}`
    let currentStatus: CanonicalMessageStatus | null = null

    const table = admin.from('tenant_settings')
    if (typeof table?.select === 'function') {
      const { data: existingMsg } = await table
        .select('setting_value')
        .eq('tenant_id', tenantId)
        .eq('setting_key', msgKey)
        .maybeSingle()
      currentStatus =
        ((existingMsg?.setting_value as { status?: CanonicalMessageStatus } | undefined)?.status) ?? null
    }

    if (shouldTransitionMessageStatus(currentStatus, nextStatus)) {
      await admin.from('tenant_settings').upsert(
        {
          tenant_id: tenantId,
          setting_key: msgKey,
          setting_value: {
            emailId,
            campaignId,
            status: nextStatus,
            recipientCount: recipients.length,
            updatedAt: event.created_at ?? new Date().toISOString(),
          },
        },
        { onConflict: 'tenant_id,setting_key' },
      )
    }
  }

  return NextResponse.json({ ok: true }, { status: 200 })
}
