'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient, verifyAdminAccess } from '@/lib/supabase/admin'
import {
  getOnboardingDripConfig,
  ONBOARDING_DRIP_SETTING_KEY,
  type OnboardingDripConfig,
} from '@/lib/onboarding/drip-service'

const stepSchema = z.object({
  dayOffset: z.union([z.literal(0), z.literal(3), z.literal(7)]),
  enabled: z.boolean(),
  subject: z.string().trim().min(3).max(160),
  body: z.string().trim().min(10).max(4000),
})

const configSchema = z.object({
  enabled: z.boolean(),
  steps: z.array(stepSchema).min(1).max(3),
})

export async function getOnboardingDripConfigAction(): Promise<OnboardingDripConfig> {
  const { tenantId } = await verifyAdminAccess()
  const admin = createAdminClient()
  return getOnboardingDripConfig(admin, tenantId)
}

export async function saveOnboardingDripConfigAction(
  input: OnboardingDripConfig,
): Promise<{ ok: boolean; error?: string }> {
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const parsed = configSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Please provide valid subject and message text for each drip step.' }
  }

  const admin = createAdminClient()
  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: ONBOARDING_DRIP_SETTING_KEY,
      setting_value: parsed.data,
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/onboarding', 'page')
  return { ok: true }
}
