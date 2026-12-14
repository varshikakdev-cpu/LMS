'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createAdminClient, verifyAdminAccess } from '@/lib/supabase/admin'
import type {
  PlacementOpportunity,
  StudentApplicationRecord,
  StudentCareerProfile,
} from '@/lib/career/types'

const opportunityInputSchema = z.object({
  title: z.string().trim().min(3).max(120),
  company: z.string().trim().min(2).max(120),
  location: z.string().trim().min(2).max(120),
  roleType: z.enum(['internship', 'full_time', 'apprenticeship', 'freelance']),
  targetSkills: z.array(z.string().trim().min(1).max(50)).max(20),
  applyUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === '' || /^https?:\/\//i.test(v), 'Must start with http:// or https://'),
})

export async function getAdminPlacementsDesk(): Promise<{
  opportunities: PlacementOpportunity[]
  optedInStudents: Array<{
    userId: string
    targetRole: string
    skills: string[]
    portfolioUrl: string
  }>
  applicationCounts: Record<string, number>
}> {
  const { tenantId } = await verifyAdminAccess()
  const admin = createAdminClient()

  const [oppRes, profilesRes, appsRes] = await Promise.all([
    admin
      .from('tenant_settings')
      .select('setting_value')
      .eq('tenant_id', tenantId)
      .like('setting_key', 'placement_opp_%')
      .order('updated_at', { ascending: false })
      .limit(100),
    admin
      .from('tenant_settings')
      .select('setting_key, setting_value')
      .eq('tenant_id', tenantId)
      .like('setting_key', 'career_profile_%')
      .limit(200),
    admin
      .from('tenant_settings')
      .select('setting_value')
      .eq('tenant_id', tenantId)
      .like('setting_key', 'career_app_%')
      .limit(500),
  ])

  const opportunities = (oppRes.data ?? [])
    .map((r) => r.setting_value as PlacementOpportunity | undefined)
    .filter((o): o is PlacementOpportunity => Boolean(o && o.id))

  // Respect student privacy: only surface students who explicitly opted in
  const optedInStudents: Array<{
    userId: string
    targetRole: string
    skills: string[]
    portfolioUrl: string
  }> = []
  for (const row of profilesRes.data ?? []) {
    const val = row.setting_value as Partial<StudentCareerProfile> | undefined
    if (!val?.placementOptIn) continue
    const userId = row.setting_key.replace(/^career_profile_/, '')
    optedInStudents.push({
      userId,
      targetRole: val.targetRole || 'Not specified',
      skills: Array.isArray(val.skills) ? val.skills : [],
      portfolioUrl: val.portfolioUrl || '',
    })
  }

  const applicationCounts: Record<string, number> = {}
  for (const row of appsRes.data ?? []) {
    const val = row.setting_value as StudentApplicationRecord | undefined
    if (!val?.stage) continue
    applicationCounts[val.stage] = (applicationCounts[val.stage] ?? 0) + 1
  }

  return { opportunities, optedInStudents, applicationCounts }
}

export async function createPlacementOpportunityAction(
  input: z.input<typeof opportunityInputSchema>,
): Promise<{ ok: boolean; opportunity?: PlacementOpportunity; error?: string }> {
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const parsed = opportunityInputSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Please fill in valid opportunity details.' }
  }

  const id = randomUUID().slice(0, 12)
  const opportunity: PlacementOpportunity = {
    id,
    ...parsed.data,
    status: 'open',
    createdAt: new Date().toISOString(),
  }

  const admin = createAdminClient()
  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: `placement_opp_${id}`,
      setting_value: opportunity,
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/placements', 'page')
  revalidatePath('/[locale]/dashboard/student/career', 'page')
  return { ok: true, opportunity }
}

export async function togglePlacementOpportunityStatusAction(
  id: string,
  status: 'open' | 'closed',
): Promise<{ ok: boolean; error?: string }> {
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const admin = createAdminClient()
  const key = `placement_opp_${id}`
  const { data: existing } = await admin
    .from('tenant_settings')
    .select('setting_value')
    .eq('tenant_id', tenantId)
    .eq('setting_key', key)
    .maybeSingle()

  const val = existing?.setting_value as PlacementOpportunity | undefined
  if (!val) return { ok: false, error: 'Opportunity not found.' }

  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: key,
      setting_value: { ...val, status },
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/placements', 'page')
  revalidatePath('/[locale]/dashboard/student/career', 'page')
  return { ok: true }
}
