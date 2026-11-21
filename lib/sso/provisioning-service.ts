/**
 * Authoritative SSO User Provisioning & Membership Engine
 * Milestone 5 Slice 5.3
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { recordInstitutionAuditEvent } from '@/lib/institution/institution-service'
import { getActiveSsoProviderForTenant } from './sso-service'
import type { SsoProvisioningResult } from './types'

export interface SsoUserContext {
  userId: string
  email: string
  firstName?: string
  lastName?: string
}

/**
 * Authoritatively handles tenant membership and provisioning after a successful SSO login.
 */
export async function handleSsoUserProvisioning(
  tenantId: string,
  user: SsoUserContext
): Promise<SsoProvisioningResult> {
  const admin = createAdminClient()
  const normalizedEmail = user.email.trim().toLowerCase()

  // 1. Verify tenant is active
  const { data: tenant, error: tenantError } = await admin
    .from('tenants')
    .select('id, status, seat_quota')
    .eq('id', tenantId)
    .single()

  if (tenantError || !tenant) {
    return { ok: false, error: 'internal_error' }
  }

  if (tenant.status !== 'active') {
    return { ok: false, error: 'tenant_suspended' }
  }

  // 2. Fetch active SSO provider for this tenant to check provisioning policy
  const ssoProvider = await getActiveSsoProviderForTenant(tenantId)
  if (!ssoProvider) {
    // If no active SSO provider, SSO flow was illegitimate
    return { ok: false, error: 'sso_not_provisioned' }
  }

  // 3. Check existing membership in tenant_users
  const { data: existingMembership } = await admin
    .from('tenant_users')
    .select('id, role, status')
    .eq('tenant_id', tenantId)
    .eq('user_id', user.userId)
    .maybeSingle()

  if (existingMembership) {
    // Revoked or suspended members MUST NOT regain access via SSO
    if (existingMembership.status !== 'active') {
      await recordInstitutionAuditEvent({
        tenantId,
        actorId: user.userId,
        actorEmail: normalizedEmail,
        action: 'sso.access_denied_suspended_member',
        resourceType: 'tenant_user',
        resourceId: existingMembership.id,
        details: { membershipStatus: existingMembership.status },
      })
      return { ok: false, error: 'member_suspended' }
    }

    // Existing active member: allow access under authoritative role
    await recordInstitutionAuditEvent({
      tenantId,
      actorId: user.userId,
      actorEmail: normalizedEmail,
      action: 'sso.login_success',
      resourceType: 'tenant_user',
      resourceId: existingMembership.id,
      details: { role: existingMembership.role },
    })

    return {
      ok: true,
      role: existingMembership.role as 'student' | 'teacher' | 'admin',
      membershipId: existingMembership.id,
    }
  }

  // 4. User is NOT an existing member. Evaluate provisioning policy:
  if (ssoProvider.provisioningPolicy === 'invitation_only') {
    // Check if there is an active pending invitation for this email
    const { data: invite } = await admin
      .from('tenant_invitations')
      .select('id, role, status, expires_at')
      .eq('tenant_id', tenantId)
      .eq('email', normalizedEmail)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .maybeSingle()

    if (!invite) {
      await recordInstitutionAuditEvent({
        tenantId,
        actorId: user.userId,
        actorEmail: normalizedEmail,
        action: 'sso.provisioning_rejected_no_invitation',
        resourceType: 'tenant',
        resourceId: tenantId,
        details: { email: normalizedEmail, policy: 'invitation_only' },
      })
      return { ok: false, error: 'sso_not_provisioned' }
    }

    // Consume invitation and provision member with invited role
    const assignedRole = invite.role as 'student' | 'teacher' | 'admin'

    const { data: newMember, error: insertError } = await admin
      .from('tenant_users')
      .insert({
        tenant_id: tenantId,
        user_id: user.userId,
        role: assignedRole,
        status: 'active',
      })
      .select('id')
      .single()

    if (insertError || !newMember) {
      return { ok: false, error: 'internal_error' }
    }

    // Mark invitation accepted
    await admin
      .from('tenant_invitations')
      .update({ status: 'accepted', updated_at: new Date().toISOString() })
      .eq('id', invite.id)

    await recordInstitutionAuditEvent({
      tenantId,
      actorId: user.userId,
      actorEmail: normalizedEmail,
      action: 'sso.user_provisioned_via_invitation',
      resourceType: 'tenant_user',
      resourceId: newMember.id,
      details: { role: assignedRole, invitationId: invite.id },
    })

    return { ok: true, role: assignedRole, membershipId: newMember.id }
  }

  // 5. JIT Student Provisioning Policy
  if (ssoProvider.provisioningPolicy === 'jit_student') {
    // Enforce seat quota before auto-provisioning!
    // Count current active members for this tenant
    const { count: currentMemberCount, error: countError } = await admin
      .from('tenant_users')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'active')

    if (countError) {
      return { ok: false, error: 'internal_error' }
    }

    const currentSeats = currentMemberCount ?? 0
    const tenantRecord = tenant as unknown as { seat_quota?: number; max_seats?: number }
    const maxSeats = tenantRecord.seat_quota ?? tenantRecord.max_seats ?? 50

    if (currentSeats >= maxSeats) {
      await recordInstitutionAuditEvent({
        tenantId,
        actorId: user.userId,
        actorEmail: normalizedEmail,
        action: 'sso.jit_quota_exceeded',
        resourceType: 'tenant',
        resourceId: tenantId,
        details: { currentSeats, maxSeats },
      })
      return { ok: false, error: 'seat_quota_exceeded' }
    }

    // Provision new student member (JIT ONLY ever provisions 'student', never 'teacher' or 'admin')
    const { data: newStudent, error: studentInsertError } = await admin
      .from('tenant_users')
      .insert({
        tenant_id: tenantId,
        user_id: user.userId,
        role: 'student',
        status: 'active',
      })
      .select('id')
      .single()

    if (studentInsertError || !newStudent) {
      return { ok: false, error: 'internal_error' }
    }

    await recordInstitutionAuditEvent({
      tenantId,
      actorId: user.userId,
      actorEmail: normalizedEmail,
      action: 'sso.user_provisioned_jit',
      resourceType: 'tenant_user',
      resourceId: newStudent.id,
      details: { role: 'student', seatUsage: `${currentSeats + 1}/${maxSeats}` },
    })

    return { ok: true, role: 'student', membershipId: newStudent.id }
  }

  return { ok: false, error: 'sso_not_provisioned' }
}
