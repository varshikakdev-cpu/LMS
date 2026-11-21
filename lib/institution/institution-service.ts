import { createAdminClient } from '@/lib/supabase/admin'
import { recordEnterpriseAuditEvent } from '@/lib/audit/audit-service'
import type { AuditCategory } from '@/lib/audit/types'
import {
  isValidHexColor,
  isSafeAssetUrl,
  sanitizeFontFamily,
  sanitizeText,
} from './branding-sanitizer'
import type {
  InstitutionProfile,
  InstitutionBranding,
  InstitutionDepartment,
  InstitutionSeatUtilization,
  InstitutionAuditLog,
  InstitutionOverviewData,
} from './types'

/**
 * Calculates current seat quota utilization for an institution.
 */
export async function getInstitutionSeatUtilization(
  tenantId: string
): Promise<InstitutionSeatUtilization> {
  const admin = createAdminClient()

  const [tenantRes, activeUsersRes, pendingInvitesRes] = await Promise.all([
    admin.from('tenants').select('seat_quota').eq('id', tenantId).single(),
    admin
      .from('tenant_users')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'active'),
    admin
      .from('tenant_invitations')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'pending'),
  ])

  const rawQuota = tenantRes.data?.seat_quota
  const seatQuota = typeof rawQuota === 'number' && rawQuota > 0 ? rawQuota : 50
  const activeSeats = activeUsersRes.count ?? 0
  const invitedSeats = pendingInvitesRes.count ?? 0
  const totalOccupied = activeSeats + invitedSeats
  const availableSeats = Math.max(0, seatQuota - totalOccupied)
  const utilizationPercent = Math.min(
    100,
    Math.round((totalOccupied / seatQuota) * 1000) / 10
  )

  return {
    activeSeats,
    invitedSeats,
    seatQuota,
    availableSeats,
    utilizationPercent,
    isNearLimit: utilizationPercent >= 90,
    isAtLimit: totalOccupied >= seatQuota,
  }
}

/**
 * Records an immutable administrative audit log entry.
 */
export async function recordInstitutionAuditEvent(params: {
  tenantId: string
  actorId?: string | null
  actorEmail?: string | null
  action: string
  resourceType: string
  resourceId?: string | null
  details?: Record<string, unknown>
  ipAddress?: string | null
}): Promise<string | null> {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('tenant_audit_logs')
      .insert({
        tenant_id: params.tenantId,
        actor_id: params.actorId ?? null,
        actor_email: params.actorEmail ?? null,
        action: params.action,
        resource_type: params.resourceType,
        resource_id: params.resourceId ?? null,
        details: (params.details ?? {}) as import('@/lib/database.types').Json,
        ip_address: params.ipAddress ?? null,
      })
      .select('id')
      .single()

    if (error) {
      console.error('[audit-log] Failed to insert audit event:', error.message)
      return null
    }

    // Mirror to canonical enterprise audit logs
    try {
      let category: AuditCategory = 'admin'
      const lowerAction = params.action.toLowerCase()
      if (lowerAction.includes('auth.') || lowerAction.includes('login')) {
        category = 'auth'
      } else if (lowerAction.includes('sso.') || lowerAction.includes('identity')) {
        category = 'identity'
      } else if (lowerAction.includes('domain.')) {
        category = 'domain'
      } else if (lowerAction.includes('course.')) {
        category = 'course'
      } else if (lowerAction.includes('exam.') || lowerAction.includes('grade.') || lowerAction.includes('assessment.')) {
        category = 'assessment'
      } else if (lowerAction.includes('cert.') || lowerAction.includes('credential.') || lowerAction.includes('badge.')) {
        category = 'credential'
      } else if (lowerAction.includes('ban') || lowerAction.includes('role') || lowerAction.includes('security.')) {
        category = 'security'
      } else if (lowerAction.includes('billing.') || lowerAction.includes('quota.')) {
        category = 'billing'
      }

      await recordEnterpriseAuditEvent({
        tenantId: params.tenantId,
        category,
        action: params.action,
        actorId: params.actorId,
        actorEmail: params.actorEmail,
        actorType: 'admin',
        resourceType: params.resourceType,
        resourceId: params.resourceId,
        outcome: 'success',
        sourceComponent: 'institution_service',
        details: params.details,
        ipAddress: params.ipAddress,
      }).catch((mirrorErr) => {
        console.error('[audit-log] Failed to mirror enterprise audit event:', mirrorErr)
      })
    } catch {
      // Non-blocking mirror
    }

    return data?.id ?? null
  } catch (err) {
    console.error('[audit-log] Unexpected error inserting audit log:', err)
    return null
  }
}

/**
 * Returns paginated audit logs for an institution.
 */
export async function getInstitutionAuditLogs(
  tenantId: string,
  options: { limit?: number; offset?: number } = {}
): Promise<InstitutionAuditLog[]> {
  const admin = createAdminClient()
  const limit = Math.min(100, Math.max(1, options.limit ?? 20))
  const offset = Math.max(0, options.offset ?? 0)

  const { data, error } = await admin
    .from('tenant_audit_logs')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  if (error || !data) {
    console.error('[audit-log] Query failed:', error?.message)
    return []
  }

  return data.map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    action: row.action,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    details: (row.details as Record<string, unknown>) ?? {},
    ipAddress: row.ip_address,
    createdAt: row.created_at,
  }))
}

/**
 * Returns full institution overview data with real DB-backed metrics.
 */
export async function getInstitutionOverview(
  tenantId: string
): Promise<InstitutionOverviewData | null> {
  const admin = createAdminClient()

  const [
    tenantRes,
    seats,
    coursesRes,
    studentsRes,
    instructorsRes,
    invitesRes,
  ] = await Promise.all([
    admin.from('tenants').select('*').eq('id', tenantId).single(),
    getInstitutionSeatUtilization(tenantId),
    admin
      .from('courses')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .is('deleted_at', null),
    admin
      .from('tenant_users')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('role', 'student')
      .eq('status', 'active'),
    admin
      .from('tenant_users')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .in('role', ['teacher', 'instructor'])
      .eq('status', 'active'),
    admin
      .from('tenant_invitations')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'pending'),
  ])

  if (tenantRes.error || !tenantRes.data) {
    return null
  }

  const t = tenantRes.data
  const departments: InstitutionDepartment[] = Array.isArray(t.departments)
    ? (t.departments as unknown as InstitutionDepartment[])
    : []

  return {
    tenantId,
    profile: {
      name: t.name,
      slug: t.slug,
      status: (t.status as InstitutionProfile['status']) || 'active',
      country: t.country,
      contactEmail: t.contact_email,
      contactPhone: t.contact_phone,
      description: t.description,
      seatQuota: t.seat_quota,
      onboardingStep: (t.onboarding_step as InstitutionProfile['onboardingStep']) || 'completed',
      createdAt: t.created_at,
    },
    branding: {
      name: t.name,
      logoUrl: t.logo_url,
      brandPrimary: t.brand_primary,
      brandSecondary: t.brand_secondary,
      brandFont: t.brand_font || 'Inter',
      description: t.description,
    },
    seats,
    counts: {
      courses: coursesRes.count ?? 0,
      students: studentsRes.count ?? 0,
      instructors: instructorsRes.count ?? 0,
      pendingInvitations: invitesRes.count ?? 0,
      departments: departments.length,
    },
  }
}

/**
 * Updates institutional branding settings with strict sanitization.
 */
export async function updateInstitutionBranding(
  tenantId: string,
  branding: {
    logoUrl?: string | null
    brandPrimary?: string | null
    brandSecondary?: string | null
    brandFont?: string | null
  },
  actor: { id: string; email?: string }
): Promise<{ ok: boolean; error?: string; branding?: InstitutionBranding }> {
  // Validate primary color
  let brandPrimary: string | null = null
  if (branding.brandPrimary !== undefined && branding.brandPrimary !== null) {
    const raw = branding.brandPrimary.trim()
    if (raw) {
      if (!isValidHexColor(raw)) {
        return { ok: false, error: 'Invalid primary brand hex color (expected #RRGGBB)' }
      }
      brandPrimary = raw
    }
  }

  // Validate secondary color
  let brandSecondary: string | null = null
  if (branding.brandSecondary !== undefined && branding.brandSecondary !== null) {
    const raw = branding.brandSecondary.trim()
    if (raw) {
      if (!isValidHexColor(raw)) {
        return { ok: false, error: 'Invalid secondary brand hex color (expected #RRGGBB)' }
      }
      brandSecondary = raw
    }
  }

  // Validate logo URL
  let logoUrl: string | null = null
  if (branding.logoUrl !== undefined && branding.logoUrl !== null) {
    const raw = branding.logoUrl.trim()
    if (raw) {
      if (!isSafeAssetUrl(raw)) {
        return { ok: false, error: 'Invalid logo URL: Must be a secure http or https link' }
      }
      logoUrl = raw
    }
  }

  const brandFont = sanitizeFontFamily(branding.brandFont)
  const admin = createAdminClient()

  const updatePayload: Record<string, unknown> = {
    brand_font: brandFont,
  }
  if (branding.brandPrimary !== undefined) updatePayload.brand_primary = brandPrimary
  if (branding.brandSecondary !== undefined) updatePayload.brand_secondary = brandSecondary
  if (branding.logoUrl !== undefined) updatePayload.logo_url = logoUrl

  const { data, error } = await admin
    .from('tenants')
    .update(updatePayload)
    .eq('id', tenantId)
    .select('name, logo_url, brand_primary, brand_secondary, brand_font, description')
    .single()

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'Failed to update branding' }
  }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'institution.branding_updated',
    resourceType: 'branding',
    resourceId: tenantId,
    details: {
      brandPrimary,
      brandSecondary,
      logoUrl,
      brandFont,
    },
  })

  return {
    ok: true,
    branding: {
      name: data.name,
      logoUrl: data.logo_url,
      brandPrimary: data.brand_primary,
      brandSecondary: data.brand_secondary,
      brandFont: data.brand_font || 'Inter',
      description: data.description,
    },
  }
}

/**
 * Updates institutional profile settings with sanitization.
 */
export async function updateInstitutionProfile(
  tenantId: string,
  profile: {
    description?: string | null
    contactEmail?: string | null
    contactPhone?: string | null
  },
  actor: { id: string; email?: string }
): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  let description: string | null = null
  if (profile.description !== undefined && profile.description !== null) {
    description = sanitizeText(profile.description, 1000)
  }

  let contactEmail: string | null = null
  if (profile.contactEmail !== undefined && profile.contactEmail !== null) {
    const email = profile.contactEmail.trim().toLowerCase()
    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { ok: false, error: 'Invalid contact email address' }
      }
      contactEmail = email
    }
  }

  let contactPhone: string | null = null
  if (profile.contactPhone !== undefined && profile.contactPhone !== null) {
    contactPhone = sanitizeText(profile.contactPhone, 30)
  }

  const updatePayload: Record<string, unknown> = {}
  if (profile.description !== undefined) updatePayload.description = description
  if (profile.contactEmail !== undefined) updatePayload.contact_email = contactEmail
  if (profile.contactPhone !== undefined) updatePayload.contact_phone = contactPhone

  const { error } = await admin
    .from('tenants')
    .update(updatePayload)
    .eq('id', tenantId)

  if (error) {
    return { ok: false, error: error.message }
  }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'institution.profile_updated',
    resourceType: 'profile',
    resourceId: tenantId,
    details: { description, contactEmail, contactPhone },
  })

  return { ok: true }
}

/**
 * Updates departments / organizational units for the institution.
 */
export async function updateInstitutionDepartments(
  tenantId: string,
  departments: InstitutionDepartment[],
  actor: { id: string; email?: string }
): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  // Validate each department
  const sanitized: InstitutionDepartment[] = []
  for (const dept of departments) {
    const name = sanitizeText(dept.name, 100)
    const code = sanitizeText(dept.code, 20).toUpperCase()
    if (!name || !code) {
      return { ok: false, error: 'Department name and code are required' }
    }
    sanitized.push({
      id: dept.id || crypto.randomUUID(),
      name,
      code,
      leadEmail: dept.leadEmail ? dept.leadEmail.trim().toLowerCase() : undefined,
      description: dept.description ? sanitizeText(dept.description, 300) : undefined,
      createdAt: dept.createdAt || new Date().toISOString(),
    })
  }

  const { error } = await admin
    .from('tenants')
    .update({ departments: sanitized as unknown as import('@/lib/database.types').Json })
    .eq('id', tenantId)

  if (error) {
    return { ok: false, error: error.message }
  }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'institution.departments_updated',
    resourceType: 'departments',
    resourceId: tenantId,
    details: { count: sanitized.length },
  })

  return { ok: true }
}
