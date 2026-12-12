'use server'

import crypto from 'crypto'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'

const CRM_STAGES = [
  'new_enquiry',
  'contacted',
  'interested',
  'counselling',
  'admission_pending',
  'enrolled',
  'archived',
] as const

export type CrmStage = (typeof CRM_STAGES)[number]

export interface EducationLeadView {
  id: string
  fullName: string
  email: string
  phone: string | null
  courseId: number | null
  courseTitle: string | null
  stage: CrmStage
  source: string
  counsellingAt: string | null
  followUpAt: string | null
  assignedTo: string | null
  assignedToName: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface CrmStaffOption {
  userId: string
  name: string
  role: string
}

async function requireStaffContext() {
  const userId = await getCurrentUserId()
  if (!userId) throw new Error('Unauthorized')
  const role = await getActiveMemberRole()
  if (role !== 'admin' && role !== 'teacher') {
    throw new Error('Forbidden: teacher or admin access required')
  }
  const tenantId = await getCurrentTenantId()
  return { userId, role, tenantId }
}

export async function listTenantStaff(): Promise<CrmStaffOption[]> {
  const { tenantId } = await requireStaffContext()
  const admin = createAdminClient()

  const { data: members } = await admin
    .from('tenant_users')
    .select('user_id, role')
    .eq('tenant_id', tenantId)
    .in('role', ['admin', 'teacher'])
    .eq('status', 'active')
    .limit(200)

  const userIds = (members ?? []).map((m) => m.user_id)
  if (userIds.length === 0) return []

  const { data: profiles } = await admin
    .from('profiles')
    .select('id, full_name, email')
    .in('id', userIds)
    .limit(200)

  const nameMap = new Map(
    (profiles ?? []).map((p) => [p.id, p.full_name || p.email || 'Staff']),
  )

  return (members ?? []).map((m) => ({
    userId: m.user_id,
    name: nameMap.get(m.user_id) || 'Staff',
    role: m.role,
  }))
}

export async function listTenantLeads(): Promise<EducationLeadView[]> {
  const { tenantId } = await requireStaffContext()
  const admin = createAdminClient()

  const { data, error } = await admin
    .from('education_leads')
    .select('id, full_name, email, phone, course_id, stage, source, counselling_at, follow_up_at, assigned_to, notes, created_at, updated_at, courses(title)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(500)

  if (error) {
    console.error('[crm] listTenantLeads error:', error)
    return []
  }

  const assignedIds = Array.from(
    new Set((data ?? []).map((r) => r.assigned_to).filter((v): v is string => Boolean(v))),
  )
  const staffMap = new Map<string, string>()
  if (assignedIds.length > 0) {
    const { data: profiles } = await admin
      .from('profiles')
      .select('id, full_name, email')
      .in('id', assignedIds)
      .limit(200)
    for (const p of profiles ?? []) {
      staffMap.set(p.id, p.full_name || p.email || 'Staff')
    }
  }

  return (data ?? []).map((row) => {
    const course = Array.isArray(row.courses) ? row.courses[0] : row.courses
    return {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      courseId: row.course_id,
      courseTitle: (course as { title?: string } | null)?.title ?? null,
      stage: row.stage as CrmStage,
      source: row.source,
      counsellingAt: row.counselling_at,
      followUpAt: row.follow_up_at,
      assignedTo: row.assigned_to,
      assignedToName: row.assigned_to ? staffMap.get(row.assigned_to) ?? null : null,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  })
}

export async function createTenantLead(input: {
  fullName: string
  email: string
  phone?: string
  courseId?: number | null
  source?: string
  counsellingAt?: string | null
  followUpAt?: string | null
  notes?: string
}) {
  const { tenantId } = await requireStaffContext()
  const fullName = input.fullName.trim()
  const email = input.email.trim().toLowerCase()
  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Valid name and email are required' }
  }

  const admin = createAdminClient()
  const { error } = await admin.from('education_leads').insert({
    tenant_id: tenantId,
    full_name: fullName,
    email,
    phone: input.phone?.trim() || null,
    course_id: input.courseId ?? null,
    stage: 'new_enquiry',
    source: input.source?.trim() || 'manual',
    counselling_at: input.counsellingAt || null,
    follow_up_at: input.followUpAt || null,
    notes: input.notes?.trim() || null,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  revalidatePath('/[locale]/dashboard/admin/crm', 'page')
  return { ok: true }
}

export async function updateLeadStage(leadId: string, stage: CrmStage) {
  const { tenantId } = await requireStaffContext()
  if (!CRM_STAGES.includes(stage)) {
    return { ok: false, error: 'Invalid stage' }
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('education_leads')
    .update({ stage, updated_at: new Date().toISOString() })
    .eq('id', leadId)
    .eq('tenant_id', tenantId)

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/crm', 'page')
  return { ok: true }
}

export async function updateLeadNotes(input: {
  leadId: string
  notes?: string
  counsellingAt?: string | null
  followUpAt?: string | null
  assignedTo?: string | null
}) {
  const { tenantId } = await requireStaffContext()
  const admin = createAdminClient()
  const { error } = await admin
    .from('education_leads')
    .update({
      notes: input.notes?.trim() || null,
      counselling_at: input.counsellingAt || null,
      follow_up_at: input.followUpAt || null,
      assigned_to: input.assignedTo || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.leadId)
    .eq('tenant_id', tenantId)

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/crm', 'page')
  return { ok: true }
}

export async function assignLeadStaff(leadId: string, assignedTo: string | null) {
  const { tenantId } = await requireStaffContext()
  const admin = createAdminClient()
  const { error } = await admin
    .from('education_leads')
    .update({
      assigned_to: assignedTo || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', leadId)
    .eq('tenant_id', tenantId)

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/crm', 'page')
  return { ok: true }
}

export async function convertLeadToEnrollment(leadId: string) {
  const { userId: actorId, tenantId } = await requireStaffContext()
  const admin = createAdminClient()

  const { data: lead } = await admin
    .from('education_leads')
    .select('id, email, course_id')
    .eq('id', leadId)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (!lead) return { ok: false, error: 'Lead not found' }

  // Check if user already has a profile — avoid duplicate student accounts
  const { data: existingProfile } = await admin
    .from('profiles')
    .select('id')
    .eq('email', lead.email)
    .maybeSingle()

  let outcome = 'invited'
  if (existingProfile?.id) {
    await admin
      .from('tenant_users')
      .upsert(
        {
          tenant_id: tenantId,
          user_id: existingProfile.id,
          role: 'student',
          status: 'active',
        },
        { onConflict: 'tenant_id,user_id' },
      )

    if (lead.course_id) {
      await admin
        .from('enrollments')
        .upsert(
          {
            tenant_id: tenantId,
            user_id: existingProfile.id,
            course_id: lead.course_id,
            status: 'active',
          },
          { onConflict: 'user_id,course_id' },
        )
    }
    outcome = 'enrolled'
  } else {
    const token = crypto.randomBytes(24).toString('hex')
    await admin.from('tenant_invitations').insert({
      tenant_id: tenantId,
      email: lead.email,
      role: 'student',
      token,
      invited_by: actorId,
      status: 'pending',
    })
  }

  await admin
    .from('education_leads')
    .update({ stage: 'enrolled', updated_at: new Date().toISOString() })
    .eq('id', leadId)
    .eq('tenant_id', tenantId)

  revalidatePath('/[locale]/dashboard/admin/crm', 'page')
  return { ok: true, outcome }
}

export async function deleteTenantLead(leadId: string) {
  const { tenantId } = await requireStaffContext()
  const admin = createAdminClient()
  const { error } = await admin
    .from('education_leads')
    .delete()
    .eq('id', leadId)
    .eq('tenant_id', tenantId)

  if (error) return { ok: false, error: error.message }
  revalidatePath('/[locale]/dashboard/admin/crm', 'page')
  return { ok: true }
}
