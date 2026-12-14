'use server'

import { createHash } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenant, getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { sendEmail } from '@/lib/email/send'
import { getMailerStatus } from '@/lib/email/status'
import {
  buildCampaignLogSettingKey,
  buildConsentSettingKey,
  buildUnsubscribeSettingKey,
  createUnsubscribeToken,
  normalizeMarketingEmail,
} from '@/lib/marketing/unsubscribe-token'
import {
  getDurableIdempotencyResult,
  saveDurableIdempotencyResult,
} from '@/lib/ai/idempotency'

const MAX_CAMPAIGN_BATCH = 50
const LEGACY_UNSUB_SETTING_KEY = 'campaign_unsubscribes'

export type AudienceSegment =
  | 'all_active_leads'
  | 'new_enquiries'
  | 'interested_leads'
  | 'enrolled_students'

export interface CampaignDeliveryLog {
  id: string
  channel: 'email'
  segment: AudienceSegment
  subject: string
  recipientCount: number
  acceptedCount: number
  failedCount: number
  sentAt: string
}

export interface WhatsAppLaunchLink {
  name: string
  phone: string
  waUrl: string
}

export interface CampaignDeliveryStats {
  delivered: number
  bounced: number
  complained: number
}

export interface CampaignAudienceSummary {
  segment: AudienceSegment
  totalMatched: number
  unsubscribedExcluded: number
  consentMissingExcluded: number
  eligibleEmailCount: number
  mailerConfigured: boolean
  mailerFrom: string | null
  whatsappLinks: WhatsAppLaunchLink[]
  recentRuns: CampaignDeliveryLog[]
  deliveryStats: CampaignDeliveryStats
}

const sendCampaignSchema = z.object({
  segment: z.enum(['all_active_leads', 'new_enquiries', 'interested_leads', 'enrolled_students']),
  subject: z.string().trim().min(3).max(180),
  body: z.string().trim().min(10).max(8000),
  idempotencyKey: z.string().trim().min(6).max(120),
})

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function requireAdminContext() {
  const [userId, tenantId, role, tenant] = await Promise.all([
    getCurrentUserId(),
    getCurrentTenantId(),
    getActiveMemberRole(),
    getCurrentTenant(),
  ])
  if (!userId || role !== 'admin') {
    throw new Error('Unauthorized: admin access required')
  }
  return { userId, tenantId, schoolName: tenant?.name || 'Our Academy' }
}

async function resolveSegmentContacts(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  tenantId: string,
  segment: AudienceSegment,
): Promise<{
  totalMatched: number
  eligible: Array<{ name: string; email: string; phone?: string | null }>
  unsubscribedExcluded: number
  consentMissingExcluded: number
  recentRuns: CampaignDeliveryLog[]
}> {
  const contacts: Array<{ name: string; email: string; phone?: string | null }> = []

  if (segment === 'enrolled_students') {
    const { data: enrollments } = await admin
      .from('enrollments')
      .select('user_id, profile:profiles!enrollments_user_id_fkey(full_name, email)')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .limit(200)

    for (const row of enrollments ?? []) {
      const prof = (Array.isArray(row.profile) ? row.profile[0] : row.profile) as
        | { full_name?: string | null; email?: string | null }
        | null
      if (prof?.email && prof.email.includes('@')) {
        contacts.push({
          name: prof.full_name?.trim() || 'Student',
          email: normalizeMarketingEmail(prof.email),
        })
      }
    }
  } else {
    let query = admin
      .from('education_leads')
      .select('full_name, email, phone, stage')
      .eq('tenant_id', tenantId)
      .neq('stage', 'archived')
      .limit(200)

    if (segment === 'new_enquiries') {
      query = query.eq('stage', 'new_enquiry')
    } else if (segment === 'interested_leads') {
      query = query.in('stage', ['interested', 'counselling', 'admission_pending'])
    }

    const { data: leads } = await query
    for (const lead of leads ?? []) {
      if (typeof lead.email === 'string' && lead.email.includes('@')) {
        contacts.push({
          name: (lead.full_name as string)?.trim() || 'Learner',
          email: normalizeMarketingEmail(lead.email),
          phone: (lead.phone as string | null) ?? null,
        })
      }
    }
  }

  // Deduplicate by normalized email
  const deduped = new Map<string, { name: string; email: string; phone?: string | null }>()
  for (const c of contacts) {
    if (!deduped.has(c.email)) deduped.set(c.email, c)
  }
  const uniqueContacts = Array.from(deduped.values())

  // Fetch per-email unsubscribes, legacy unsubscribes, explicit consents, and atomic logs
  const unsubKeys = uniqueContacts.map((c) => buildUnsubscribeSettingKey(c.email))
  const consentKeys = uniqueContacts.map((c) => buildConsentSettingKey(c.email))
  const lookupKeys = [LEGACY_UNSUB_SETTING_KEY, ...unsubKeys, ...consentKeys]

  const [settingsRes, logsRes] = await Promise.all([
    lookupKeys.length > 0
      ? admin
          .from('tenant_settings')
          .select('setting_key, setting_value')
          .eq('tenant_id', tenantId)
          .in('setting_key', lookupKeys)
      : Promise.resolve({ data: [] }),
    admin
      .from('tenant_settings')
      .select('setting_key, setting_value')
      .eq('tenant_id', tenantId)
      .like('setting_key', 'camp_log_%')
      .order('updated_at', { ascending: false })
      .limit(20),
  ])

  const settingMap = new Map<string, unknown>()
  for (const row of settingsRes.data ?? []) {
    settingMap.set(row.setting_key, row.setting_value)
  }

  const legacyUnsubEmails = Array.isArray(
    (settingMap.get(LEGACY_UNSUB_SETTING_KEY) as { emails?: unknown })?.emails,
  )
    ? ((settingMap.get(LEGACY_UNSUB_SETTING_KEY) as { emails: string[] }).emails)
    : []
  const legacyUnsubSet = new Set(legacyUnsubEmails.map(normalizeMarketingEmail))

  const eligible: Array<{ name: string; email: string; phone?: string | null }> = []
  let unsubscribedExcluded = 0
  let consentMissingExcluded = 0

  for (const c of uniqueContacts) {
    const isUnsubscribed =
      legacyUnsubSet.has(c.email) || settingMap.has(buildUnsubscribeSettingKey(c.email))
    if (isUnsubscribed) {
      unsubscribedExcluded += 1
      continue
    }

    const consentVal = settingMap.get(buildConsentSettingKey(c.email)) as
      | { consented?: boolean }
      | undefined
    if (!consentVal?.consented) {
      consentMissingExcluded += 1
      continue
    }

    eligible.push(c)
  }

  const recentRuns: CampaignDeliveryLog[] = []
  for (const row of logsRes.data ?? []) {
    const val = row.setting_value as CampaignDeliveryLog | undefined
    if (val && typeof val.subject === 'string') {
      recentRuns.push(val)
    }
  }

  return {
    totalMatched: uniqueContacts.length,
    eligible,
    unsubscribedExcluded,
    consentMissingExcluded,
    recentRuns,
  }
}

export async function recordMarketingOptIn(
  email: string,
  source = 'admin_verified_opt_in',
): Promise<{ ok: boolean; error?: string }> {
  const { tenantId } = await requireAdminContext()
  const normalized = normalizeMarketingEmail(email)
  if (!normalized.includes('@')) {
    return { ok: false, error: 'Valid email is required.' }
  }

  const admin = createAdminClient()
  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: buildConsentSettingKey(normalized),
      setting_value: {
        email: normalized,
        consented: true,
        source,
        consentedAt: new Date().toISOString(),
      },
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/marketing', 'page')
  return { ok: true }
}

export async function getCampaignAudienceAndLogs(
  segment: AudienceSegment,
  whatsappMessage?: string,
): Promise<CampaignAudienceSummary> {
  const { tenantId } = await requireAdminContext()
  const admin = createAdminClient()
  const mailer = getMailerStatus()

  const {
    totalMatched,
    eligible,
    unsubscribedExcluded,
    consentMissingExcluded,
    recentRuns,
  } = await resolveSegmentContacts(admin, tenantId, segment)

  const { data: evtRows } = await admin
    .from('tenant_settings')
    .select('setting_value')
    .eq('tenant_id', tenantId)
    .like('setting_key', 'camp_evt_%')
    .order('updated_at', { ascending: false })
    .limit(200)

  const deliveryStats: CampaignDeliveryStats = { delivered: 0, bounced: 0, complained: 0 }
  for (const row of evtRows ?? []) {
    const val = row.setting_value as { type?: string } | undefined
    if (val?.type === 'email.delivered') deliveryStats.delivered += 1
    else if (val?.type === 'email.bounced') deliveryStats.bounced += 1
    else if (val?.type === 'email.complained') deliveryStats.complained += 1
  }

  const encodedMsg = encodeURIComponent(whatsappMessage?.trim() || '')
  const whatsappLinks: WhatsAppLaunchLink[] = []
  for (const c of eligible) {
    if (!c.phone) continue
    const digits = c.phone.replace(/\D/g, '')
    if (digits.length < 8) continue
    whatsappLinks.push({
      name: c.name,
      phone: c.phone,
      waUrl: `https://wa.me/${digits}${encodedMsg ? `?text=${encodedMsg}` : ''}`,
    })
    if (whatsappLinks.length >= 25) break
  }

  return {
    segment,
    totalMatched,
    unsubscribedExcluded,
    consentMissingExcluded,
    eligibleEmailCount: eligible.length,
    mailerConfigured: mailer.configured,
    mailerFrom: mailer.from,
    whatsappLinks,
    recentRuns,
    deliveryStats,
  }
}

export async function sendApprovedEmailCampaign(input: {
  segment: AudienceSegment
  subject: string
  body: string
  idempotencyKey: string
}): Promise<{
  ok: boolean
  recipientCount?: number
  acceptedCount?: number
  failedCount?: number
  error?: string
}> {
  const { userId, tenantId, schoolName } = await requireAdminContext()
  const parsed = sendCampaignSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Please provide a valid subject, message body, and segment.' }
  }

  const mailer = getMailerStatus()
  if (!mailer.configured) {
    return {
      ok: false,
      error: 'Email mailer is not configured. Set RESEND_API_KEY and EMAIL_FROM first.',
    }
  }

  const admin = createAdminClient()
  const payloadForIdem = {
    segment: parsed.data.segment,
    subject: parsed.data.subject,
    body: parsed.data.body,
  }

  const durableHit = await getDurableIdempotencyResult<{
    ok: true
    recipientCount: number
    acceptedCount: number
    failedCount: number
  }>(admin, {
    scope: 'campaign_email',
    tenantId,
    userId,
    idempotencyKey: parsed.data.idempotencyKey,
    payload: payloadForIdem,
  })
  if (durableHit.hit) {
    if (durableHit.mismatch) {
      return { ok: false, error: 'Idempotency key already used for a different campaign.' }
    }
    return durableHit.result
  }

  const { eligible } = await resolveSegmentContacts(admin, tenantId, parsed.data.segment)
  const batch = eligible.slice(0, MAX_CAMPAIGN_BATCH)

  if (batch.length === 0) {
    return {
      ok: false,
      error: 'No consented, subscribed recipients found for this segment.',
    }
  }

  const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || 'https://hottn.com').replace(/\/$/, '')
  const safeBodyHtml = escapeHtml(parsed.data.body).replace(/\n/g, '<br />')

  let acceptedCount = 0
  let failedCount = 0

  for (const recipient of batch) {
    const unsubToken = createUnsubscribeToken(tenantId, recipient.email)
    const unsubUrl = `${siteBase}/api/marketing/unsubscribe?token=${encodeURIComponent(unsubToken)}`
    const recipientHash = createHash('sha256')
      .update(`${parsed.data.idempotencyKey}:${recipient.email}`)
      .digest('hex')
      .slice(0, 24)

    const html = `<div style="font-family:sans-serif;max-width:600px;margin:auto;line-height:1.6;">
  <p>Hi ${escapeHtml(recipient.name)},</p>
  <div>${safeBodyHtml}</div>
  <hr style="margin:28px 0;border:none;border-top:1px solid #e5e7eb;" />
  <p style="font-size:12px;color:#6b7280;">
    Sent by ${escapeHtml(schoolName)}.
    <a href="${unsubUrl}" style="color:#6b7280;">Unsubscribe from marketing emails</a>
  </p>
</div>`

    const sent = await sendEmail({
      to: recipient.email,
      subject: parsed.data.subject,
      html,
      idempotencyKey: `camp_${recipientHash}`,
      tags: [
        { name: 'tenant_id', value: tenantId },
        { name: 'campaign_id', value: parsed.data.idempotencyKey },
      ],
    })
    if (sent) acceptedCount += 1
    else failedCount += 1
  }

  const runLog: CampaignDeliveryLog = {
    id: parsed.data.idempotencyKey,
    channel: 'email',
    segment: parsed.data.segment,
    subject: parsed.data.subject,
    recipientCount: batch.length,
    acceptedCount,
    failedCount,
    sentAt: new Date().toISOString(),
  }

  // Atomic per-run log key so simultaneous campaign runs never overwrite each other
  await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: buildCampaignLogSettingKey(parsed.data.idempotencyKey),
      setting_value: runLog,
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  const result = {
    ok: true as const,
    recipientCount: batch.length,
    acceptedCount,
    failedCount,
  }

  await saveDurableIdempotencyResult(admin, {
    scope: 'campaign_email',
    tenantId,
    userId,
    idempotencyKey: parsed.data.idempotencyKey,
    payload: payloadForIdem,
    result,
  })

  revalidatePath('/[locale]/dashboard/admin/marketing', 'page')
  return result
}
