import { createAdminClient } from '@/lib/supabase/admin'
import { validateSchoolSlug } from '@/lib/tenant/school-slug'
import { recordInstitutionAuditEvent } from './institution-service'

export interface RegistrationValidationResult {
  ok: boolean
  errors?: Record<string, string>
  slug?: string
  name?: string
}

/**
 * Validates registration data for a new institution.
 */
export function validateInstitutionRegistration(input: {
  name?: unknown
  slug?: unknown
}): RegistrationValidationResult {
  const errors: Record<string, string> = {}

  if (typeof input.name !== 'string' || !input.name.trim()) {
    errors.name = 'Institution name is required'
  } else if (input.name.trim().length < 2) {
    errors.name = 'Institution name must be at least 2 characters'
  } else if (input.name.trim().length > 100) {
    errors.name = 'Institution name must be at most 100 characters'
  }

  const slugRes = validateSchoolSlug(input.slug)
  if (!slugRes.ok) {
    errors.slug = slugRes.error
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    name: (input.name as string).trim(),
    slug: slugRes.ok ? slugRes.slug : undefined,
  }
}

/**
 * Checks if an institution with a duplicate or confusingly similar name exists.
 */
export async function checkDuplicateOrganization(
  name: string,
  excludeTenantId?: string
): Promise<{ exists: boolean; matchedName?: string }> {
  const admin = createAdminClient()
  const trimmed = name.trim().toLowerCase()

  let query = admin
    .from('tenants')
    .select('id, name')
    .ilike('name', trimmed)
    .limit(1)

  if (excludeTenantId) {
    query = query.neq('id', excludeTenantId)
  }

  const { data } = await query.maybeSingle()
  if (data) {
    return { exists: true, matchedName: data.name }
  }

  return { exists: false }
}

/**
 * Updates the institutional onboarding step progress.
 */
export async function updateOnboardingProgress(
  tenantId: string,
  step: 'profile' | 'branding' | 'departments' | 'invitations' | 'completed',
  actor: { id: string; email?: string }
): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  const validSteps = ['profile', 'branding', 'departments', 'invitations', 'completed']
  if (!validSteps.includes(step)) {
    return { ok: false, error: 'Invalid onboarding step' }
  }

  const { error } = await admin
    .from('tenants')
    .update({ onboarding_step: step })
    .eq('id', tenantId)

  if (error) {
    return { ok: false, error: error.message }
  }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'institution.onboarding_step_updated',
    resourceType: 'onboarding',
    resourceId: tenantId,
    details: { step },
  })

  return { ok: true }
}
