import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  extractTagValue,
  verifyResendWebhookSignature,
  type ResendWebhookEvent,
} from '@/lib/email/resend-webhook'
import {
  buildUnsubscribeSettingKey,
  normalizeMarketingEmail,
} from '@/lib/marketing/unsubscribe-token'

export const dynamic = 'force-dynamic'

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

  if (!tenantId) {
    // Non-campaign / untagged email event — acknowledge cleanly
    return NextResponse.json({ ok: true, ignored: true }, { status: 200 })
  }

  const admin = createAdminClient()

  // Auto-suppress bounced or spam-complained addresses atomically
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

  // Record atomic delivery-event marker keyed by email_id + event type (idempotent on webhook retries)
  const emailId = event.data?.email_id || `${Date.now()}`
  const eventKey = `camp_evt_${emailId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)}_${event.type.replace(/[^a-zA-Z0-9_]/g, '_')}`
  await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: eventKey,
      setting_value: {
        emailId,
        campaignId,
        type: event.type,
        recipientCount: recipients.length,
        recordedAt: event.created_at ?? new Date().toISOString(),
      },
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  return NextResponse.json({ ok: true }, { status: 200 })
}
