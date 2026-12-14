import { createHash } from 'node:crypto'
import { sendEmail } from '@/lib/email/send'
import {
  buildUnsubscribeSettingKey,
  normalizeMarketingEmail,
} from '@/lib/marketing/unsubscribe-token'

export const ONBOARDING_DRIP_SETTING_KEY = 'onboarding_drip_config'

export interface OnboardingDripStep {
  dayOffset: 0 | 3 | 7
  enabled: boolean
  subject: string
  body: string
}

export interface OnboardingDripConfig {
  enabled: boolean
  steps: OnboardingDripStep[]
}

export const DEFAULT_ONBOARDING_DRIP_CONFIG: OnboardingDripConfig = {
  enabled: false,
  steps: [
    {
      dayOffset: 0,
      enabled: true,
      subject: 'Welcome to {{schoolName}} — Your cohort is ready',
      body: 'Hi {{studentName}},\n\nWelcome to {{schoolName}}! Your cohort seat is active. Sign in to start your first lesson today.',
    },
    {
      dayOffset: 3,
      enabled: true,
      subject: 'Day 3 check-in: Continue your lessons at {{schoolName}}',
      body: 'Hi {{studentName}},\n\nHave you completed your first lesson yet? Log in to {{schoolName}} and ask Aristotle AI Tutor if you need help with any concept.',
    },
    {
      dayOffset: 7,
      enabled: true,
      subject: 'Week 1 milestone: Keep your momentum going',
      body: 'Hi {{studentName}},\n\nYou have been in your cohort for 1 week! Review your progress dashboard and complete your upcoming practice exercises.',
    },
  ],
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderTemplate(template: string, vars: { schoolName: string; studentName: string }): string {
  return template
    .replace(/\{\{schoolName\}\}/g, vars.schoolName)
    .replace(/\{\{studentName\}\}/g, vars.studentName)
}

export function buildDripSentSettingKey(
  tenantId: string,
  cohortId: string,
  userId: string,
  dayOffset: number,
): string {
  const digest = createHash('sha256')
    .update(`${tenantId}:${cohortId}:${userId}:${dayOffset}`)
    .digest('hex')
    .slice(0, 32)
  return `drip_sent_${digest}`
}

export async function getOnboardingDripConfig(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  tenantId: string,
): Promise<OnboardingDripConfig> {
  const { data } = await admin
    .from('tenant_settings')
    .select('setting_value')
    .eq('tenant_id', tenantId)
    .eq('setting_key', ONBOARDING_DRIP_SETTING_KEY)
    .maybeSingle()

  const raw = data?.setting_value as Partial<OnboardingDripConfig> | undefined
  if (!raw || !Array.isArray(raw.steps)) {
    return DEFAULT_ONBOARDING_DRIP_CONFIG
  }
  return {
    enabled: Boolean(raw.enabled),
    steps: raw.steps,
  }
}

export async function runCohortOnboardingDrip(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  now: Date = new Date(),
): Promise<{
  tenantsProcessed: number
  emailsSent: number
  emailsSkipped: number
  errors: string[]
}> {
  const { data: configRows, error: cfgErr } = await admin
    .from('tenant_settings')
    .select('tenant_id, setting_value')
    .eq('setting_key', ONBOARDING_DRIP_SETTING_KEY)
    .limit(200)

  if (cfgErr) {
    return { tenantsProcessed: 0, emailsSent: 0, emailsSkipped: 0, errors: [cfgErr.message] }
  }

  let tenantsProcessed = 0
  let emailsSent = 0
  let emailsSkipped = 0
  const errors: string[] = []

  for (const row of configRows ?? []) {
    const config = row.setting_value as Partial<OnboardingDripConfig> | undefined
    if (!config?.enabled || !Array.isArray(config.steps)) continue

    const enabledSteps = config.steps.filter((s) => s.enabled)
    if (enabledSteps.length === 0) continue

    const tenantId = row.tenant_id as string
    tenantsProcessed += 1

    const [tenantRes, membersRes] = await Promise.all([
      admin.from('tenants').select('name').eq('id', tenantId).maybeSingle(),
      admin
        .from('tenant_cohort_members')
        .select(
          'cohort_id, user_id, added_at, profile:profiles!tenant_cohort_members_user_id_fkey(full_name, email)',
        )
        .eq('tenant_id', tenantId)
        .limit(500),
    ])

    const schoolName = (tenantRes.data?.name as string | undefined)?.trim() || 'Our Academy'
    const members = (membersRes.data ?? []) as Array<{
      cohort_id: string
      user_id: string
      added_at: string
      profile?: { full_name?: string | null; email?: string | null } | Array<{ full_name?: string | null; email?: string | null }> | null
    }>

    for (const member of members) {
      const prof = Array.isArray(member.profile) ? member.profile[0] : member.profile
      const rawEmail = prof?.email
      if (!rawEmail || !rawEmail.includes('@')) continue

      const email = normalizeMarketingEmail(rawEmail)
      const studentName = prof?.full_name?.trim() || 'Learner'
      const addedMs = new Date(member.added_at).getTime()
      if (!Number.isFinite(addedMs)) continue

      const daysSinceJoined = Math.floor((now.getTime() - addedMs) / 86_400_000)
      const matchingStep = enabledSteps.find((s) => s.dayOffset === daysSinceJoined)
      if (!matchingStep) continue

      const unsubKey = buildUnsubscribeSettingKey(email)
      const sentKey = buildDripSentSettingKey(
        tenantId,
        member.cohort_id,
        member.user_id,
        matchingStep.dayOffset,
      )

      const { data: guards } = await admin
        .from('tenant_settings')
        .select('setting_key')
        .eq('tenant_id', tenantId)
        .in('setting_key', [unsubKey, sentKey])

      if ((guards ?? []).length > 0) {
        emailsSkipped += 1
        continue
      }

      const subject = renderTemplate(matchingStep.subject, { schoolName, studentName })
      const bodyText = renderTemplate(matchingStep.body, { schoolName, studentName })
      const html = `<div style="font-family:sans-serif;max-width:600px;margin:auto;line-height:1.6;">${escapeHtml(bodyText).replace(/\n/g, '<br />')}</div>`

      const ok = await sendEmail({
        to: email,
        subject,
        html,
        idempotencyKey: sentKey,
        tags: [
          { name: 'tenant_id', value: tenantId },
          { name: 'drip_day', value: String(matchingStep.dayOffset) },
        ],
      })

      if (ok) {
        await admin.from('tenant_settings').upsert(
          {
            tenant_id: tenantId,
            setting_key: sentKey,
            setting_value: {
              cohortId: member.cohort_id,
              userId: member.user_id,
              dayOffset: matchingStep.dayOffset,
              sentAt: now.toISOString(),
            },
          },
          { onConflict: 'tenant_id,setting_key' },
        )
        emailsSent += 1
      } else {
        errors.push(`Failed to send day-${matchingStep.dayOffset} drip to ${email}`)
      }
    }
  }

  return { tenantsProcessed, emailsSent, emailsSkipped, errors }
}
