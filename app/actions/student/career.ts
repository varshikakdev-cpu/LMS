'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import {
  DEFAULT_CAREER_PROFILE,
  type ApplicationStage,
  type PlacementOpportunity,
  type StudentApplicationRecord,
  type StudentCareerProfile,
} from '@/lib/career/types'

const urlOrEmpty = z
  .string()
  .trim()
  .max(300)
  .refine(
    (v) => v === '' || /^https?:\/\//i.test(v),
    'Must start with http:// or https://',
  )

const careerProfileSchema = z.object({
  headline: z.string().trim().max(160),
  targetRole: z.string().trim().max(120),
  skills: z.array(z.string().trim().min(1).max(50)).max(25),
  portfolioUrl: urlOrEmpty,
  linkedinUrl: urlOrEmpty,
  githubUrl: urlOrEmpty,
  placementOptIn: z.boolean(),
})

const applicationStageSchema = z.object({
  opportunityId: z.string().trim().min(3).max(80),
  stage: z.enum(['interested', 'applied', 'interviewing', 'placed']),
})

function profileSettingKey(userId: string): string {
  return `career_profile_${userId}`
}

function appSettingKey(userId: string, opportunityId: string): string {
  return `career_app_${userId}_${opportunityId}`
}

export async function getStudentCareerWorkspace(): Promise<{
  profile: StudentCareerProfile
  certificates: Array<{
    certificateId: string
    courseTitle: string
    verificationCode: string
    issuedAt: string
  }>
  opportunities: PlacementOpportunity[]
  applications: Record<string, ApplicationStage>
}> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) {
    throw new Error('Unauthorized')
  }

  const supabase = await createClient()
  const admin = createAdminClient()

  const [profileRes, certsRes, oppRes, appsRes] = await Promise.all([
    admin
      .from('tenant_settings')
      .select('setting_value')
      .eq('tenant_id', tenantId)
      .eq('setting_key', profileSettingKey(userId))
      .maybeSingle(),
    supabase
      .from('certificates')
      .select('certificate_id, verification_code, issued_at, courses(title)')
      .eq('user_id', userId)
      .eq('tenant_id', tenantId)
      .is('revoked_at', null)
      .order('issued_at', { ascending: false })
      .limit(50),
    admin
      .from('tenant_settings')
      .select('setting_value')
      .eq('tenant_id', tenantId)
      .like('setting_key', 'placement_opp_%')
      .order('updated_at', { ascending: false })
      .limit(50),
    admin
      .from('tenant_settings')
      .select('setting_value')
      .eq('tenant_id', tenantId)
      .like('setting_key', `career_app_${userId}_%`)
      .limit(100),
  ])

  const rawProfile = profileRes.data?.setting_value as Partial<StudentCareerProfile> | undefined
  const profile: StudentCareerProfile = rawProfile
    ? {
        headline: rawProfile.headline ?? '',
        targetRole: rawProfile.targetRole ?? '',
        skills: Array.isArray(rawProfile.skills) ? rawProfile.skills : [],
        portfolioUrl: rawProfile.portfolioUrl ?? '',
        linkedinUrl: rawProfile.linkedinUrl ?? '',
        githubUrl: rawProfile.githubUrl ?? '',
        placementOptIn: Boolean(rawProfile.placementOptIn),
        updatedAt: rawProfile.updatedAt,
      }
    : DEFAULT_CAREER_PROFILE

  const certificates = (certsRes.data ?? []).map((c) => {
    const course = (Array.isArray(c.courses) ? c.courses[0] : c.courses) as
      | { title?: string }
      | null
    return {
      certificateId: String(c.certificate_id),
      courseTitle: course?.title ?? 'Course Certificate',
      verificationCode: c.verification_code,
      issuedAt: c.issued_at,
    }
  })

  const opportunities = (oppRes.data ?? [])
    .map((r) => r.setting_value as PlacementOpportunity | undefined)
    .filter((o): o is PlacementOpportunity => Boolean(o && o.id && o.status === 'open'))

  const applications: Record<string, ApplicationStage> = {}
  for (const r of appsRes.data ?? []) {
    const val = r.setting_value as StudentApplicationRecord | undefined
    if (val?.opportunityId && val?.stage) {
      applications[val.opportunityId] = val.stage
    }
  }

  return { profile, certificates, opportunities, applications }
}

export async function saveStudentCareerProfileAction(
  input: StudentCareerProfile,
): Promise<{ ok: boolean; error?: string }> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) return { ok: false, error: 'Unauthorized' }

  const parsed = careerProfileSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Please check your career profile fields and URLs.' }
  }

  const admin = createAdminClient()
  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: profileSettingKey(userId),
      setting_value: {
        ...parsed.data,
        updatedAt: new Date().toISOString(),
      },
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/student/career', 'page')
  return { ok: true }
}

export async function updateOpportunityApplicationAction(
  input: z.input<typeof applicationStageSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const [userId, tenantId] = await Promise.all([getCurrentUserId(), getCurrentTenantId()])
  if (!userId) return { ok: false, error: 'Unauthorized' }

  const parsed = applicationStageSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Invalid application status update.' }
  }

  const admin = createAdminClient()
  // Verify opportunity exists within this tenant
  const { data: oppRow } = await admin
    .from('tenant_settings')
    .select('setting_key')
    .eq('tenant_id', tenantId)
    .eq('setting_key', `placement_opp_${parsed.data.opportunityId}`)
    .maybeSingle()

  if (!oppRow) {
    return { ok: false, error: 'Opportunity not found in this organization.' }
  }

  const record: StudentApplicationRecord = {
    opportunityId: parsed.data.opportunityId,
    stage: parsed.data.stage,
    updatedAt: new Date().toISOString(),
  }

  const { error } = await admin.from('tenant_settings').upsert(
    {
      tenant_id: tenantId,
      setting_key: appSettingKey(userId, parsed.data.opportunityId),
      setting_value: record,
    },
    { onConflict: 'tenant_id,setting_key' },
  )

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/student/career', 'page')
  return { ok: true }
}
