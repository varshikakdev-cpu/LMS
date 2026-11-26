/**
 * Enterprise Institutional SSO Service
 * Milestone 5 Slice 5.3
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { recordInstitutionAuditEvent } from '@/lib/institution/institution-service'
import {
  validateIssuer,
  validateMetadataUrl,
  validateEmailDomains,
} from './saml-validator'
import type {
  TenantSsoProviderRecord,
  RequestSsoProviderInput,
  SsoOperationResult,
  SpMetadataDetails,
  SsoInitiateResult,
  SsoProviderStatus,
} from './types'

function mapRowToProviderRecord(row: Record<string, unknown>): TenantSsoProviderRecord {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    providerId: (row.provider_id as string | null) ?? null,
    providerName: String(row.provider_name),
    protocolType: (row.protocol_type as 'saml' | 'oidc') || 'saml',
    issuer: String(row.issuer),
    metadataUrl: (row.metadata_url as string | null) ?? null,
    metadataXml: (row.metadata_xml as string | null) ?? null,
    emailDomains: (row.email_domains as string[]) || [],
    attributeMapping: (row.attribute_mapping as TenantSsoProviderRecord['attributeMapping']) || { email: 'email' },
    provisioningPolicy: (row.provisioning_policy as 'invitation_only' | 'jit_student') || 'invitation_only',
    status: (row.status as SsoProviderStatus) || 'requested',
    failureReason: (row.failure_reason as string | null) ?? null,
    lastVerifiedAt: (row.last_verified_at as string | null) ?? null,
    createdBy: (row.created_by as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

/**
 * Returns Service Provider (SP) connection parameters for IT administrators.
 */
export function getSpMetadata(): SpMetadataDetails {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://auth.preciopana.com'
  const normalizedUrl = supabaseUrl.replace(/\/+$/, '')

  return {
    entityId: `${normalizedUrl}/auth/v1/sso/saml/metadata`,
    acsUrl: `${normalizedUrl}/auth/v1/sso/saml/acs`,
    nameIdFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
    singleLogoutUrl: `${normalizedUrl}/auth/v1/sso/saml/slo`,
    requiredAttributes: [
      { name: 'email', description: 'Institutional email address of the user (Required)' },
      { name: 'first_name', description: 'User given name (Optional)' },
      { name: 'last_name', description: 'User family name (Optional)' },
    ],
  }
}

/**
 * Requests registration of an institutional SSO provider.
 * Enforces validation, rejects OIDC with an explicit boundary block,
 * and records an immutable audit event.
 */
export async function requestSsoProvider(
  tenantId: string,
  input: RequestSsoProviderInput,
  actor: { id: string; email?: string }
): Promise<SsoOperationResult> {
  const admin = createAdminClient()

  // 1. Validate Provider Name
  const providerName = input.providerName?.trim()
  if (!providerName || providerName.length < 2) {
    return { ok: false, error: 'Provider name must be at least 2 characters' }
  }

  // 2. Protocol Boundary Check (SAML 2.0 vs OIDC)
  if (input.protocolType === 'oidc') {
    return {
      ok: false,
      error: 'Inbound OIDC federation is not currently supported natively by the authentication provider. Use SAML 2.0 or an approved identity broker.',
    }
  }

  // 3. Validate Issuer / EntityID
  const issuerResult = validateIssuer(input.issuer)
  if (!issuerResult.ok || !issuerResult.issuer) {
    return { ok: false, error: issuerResult.error || 'Invalid issuer' }
  }
  const issuer = issuerResult.issuer

  // 4. Validate Metadata URL
  const metaUrlResult = validateMetadataUrl(input.metadataUrl)
  if (!metaUrlResult.ok) {
    return { ok: false, error: metaUrlResult.error || 'Invalid metadata URL' }
  }

  // 5. Validate Email Domains
  const domainsResult = validateEmailDomains(input.emailDomains)
  if (!domainsResult.ok || !domainsResult.sanitizedDomains) {
    return { ok: false, error: domainsResult.error || 'Invalid email domains' }
  }
  const emailDomains = domainsResult.sanitizedDomains

  // 6. Check if this issuer is already registered for this tenant
  const { data: existing } = await admin
    .from('tenant_sso_providers')
    .select('id, status')
    .eq('tenant_id', tenantId)
    .ilike('issuer', issuer)
    .neq('status', 'removed')
    .maybeSingle()

  if (existing) {
    return { ok: false, error: 'An SSO provider with this Issuer (EntityID) already exists for this institution' }
  }

  const provisioningPolicy = input.provisioningPolicy === 'jit_student' ? 'jit_student' : 'invitation_only'
  const attributeMapping = {
    email: input.attributeMapping?.email || 'email',
    firstName: input.attributeMapping?.firstName || 'first_name',
    lastName: input.attributeMapping?.lastName || 'last_name',
  }

  // 7. Insert provider in 'requested' state
  const { data: inserted, error: insertError } = await admin
    .from('tenant_sso_providers')
    .insert({
      tenant_id: tenantId,
      provider_name: providerName,
      protocol_type: 'saml',
      issuer,
      metadata_url: metaUrlResult.url || null,
      metadata_xml: input.metadataXml?.trim() || null,
      email_domains: emailDomains,
      attribute_mapping: attributeMapping,
      provisioning_policy: provisioningPolicy,
      status: 'requested',
      created_by: actor.id,
    })
    .select('*')
    .single()

  if (insertError || !inserted) {
    return { ok: false, error: 'Failed to record SSO provider configuration' }
  }

  const record = mapRowToProviderRecord(inserted)

  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'sso.provider_requested',
    resourceType: 'sso_provider',
    resourceId: record.id,
    details: {
      providerName: record.providerName,
      issuer: record.issuer,
      emailDomains: record.emailDomains,
      provisioningPolicy: record.provisioningPolicy,
    },
  })

  return { ok: true, provider: record }
}

/**
 * Returns all non-removed SSO providers for an institution.
 */
export async function getTenantSsoProviders(tenantId: string): Promise<TenantSsoProviderRecord[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_sso_providers')
    .select('*')
    .eq('tenant_id', tenantId)
    .neq('status', 'removed')
    .order('created_at', { ascending: false })

  if (error || !data) return []
  return data.map(mapRowToProviderRecord)
}

/**
 * Gets the active SSO provider for a tenant, if configured.
 */
export async function getActiveSsoProviderForTenant(tenantId: string): Promise<TenantSsoProviderRecord | null> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_sso_providers')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .maybeSingle()

  if (error || !data) return null
  return mapRowToProviderRecord(data)
}

/**
 * Finds an active SSO provider by learner email domain.
 */
export async function findSsoProviderByEmailDomain(domain: string): Promise<TenantSsoProviderRecord | null> {
  const normalized = domain.trim().toLowerCase()
  if (!normalized) return null

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_sso_providers')
    .select('*')
    .contains('email_domains', [normalized])
    .eq('status', 'active')
    .limit(1)
    .maybeSingle()

  if (error || !data) return null
  return mapRowToProviderRecord(data)
}

/**
 * Super-Admin method to activate or update provider status.
 */
export async function updateSsoProviderStatus(
  providerId: string,
  newStatus: SsoProviderStatus,
  actor: { id: string; email?: string },
  options?: { externalProviderId?: string; failureReason?: string }
): Promise<SsoOperationResult> {
  const admin = createAdminClient()

  const { data: provider, error } = await admin
    .from('tenant_sso_providers')
    .select('*')
    .eq('id', providerId)
    .single()

  if (error || !provider) {
    return { ok: false, error: 'SSO provider not found' }
  }

  const updatePayload: Record<string, unknown> = {
    status: newStatus,
    updated_at: new Date().toISOString(),
  }

  if (options?.externalProviderId) {
    updatePayload.provider_id = options.externalProviderId
  }
  if (options?.failureReason !== undefined) {
    updatePayload.failure_reason = options.failureReason
  }
  if (newStatus === 'active') {
    updatePayload.last_verified_at = new Date().toISOString()
  }

  const { data: updated, error: updateError } = await admin
    .from('tenant_sso_providers')
    .update(updatePayload)
    .eq('id', providerId)
    .select('*')
    .single()

  if (updateError || !updated) {
    return { ok: false, error: 'Failed to update SSO provider status' }
  }

  const record = mapRowToProviderRecord(updated)

  await recordInstitutionAuditEvent({
    tenantId: record.tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: newStatus === 'active' ? 'sso.provider_activated' : 'sso.provider_status_updated',
    resourceType: 'sso_provider',
    resourceId: providerId,
    details: {
      status: newStatus,
      externalProviderId: record.providerId,
    },
  })

  return { ok: true, provider: record }
}

/**
 * Removes an SSO provider (soft removal).
 */
export async function removeSsoProvider(
  providerId: string,
  actor: { id: string; email?: string }
): Promise<SsoOperationResult> {
  const admin = createAdminClient()

  const { data: provider, error } = await admin
    .from('tenant_sso_providers')
    .select('*')
    .eq('id', providerId)
    .single()

  if (error || !provider) {
    return { ok: false, error: 'SSO provider not found' }
  }

  const { data: updated, error: updateError } = await admin
    .from('tenant_sso_providers')
    .update({ status: 'removed', updated_at: new Date().toISOString() })
    .eq('id', providerId)
    .select('*')
    .single()

  if (updateError || !updated) {
    return { ok: false, error: 'Failed to remove SSO provider' }
  }

  const record = mapRowToProviderRecord(updated)

  await recordInstitutionAuditEvent({
    tenantId: record.tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'sso.provider_removed',
    resourceType: 'sso_provider',
    resourceId: providerId,
    details: { providerName: record.providerName },
  })

  return { ok: true, provider: record }
}

/**
 * Initiates an SP-initiated SAML SSO login.
 */
export async function initiateSsoLogin(
  tenantId: string,
  redirectTo: string
): Promise<SsoInitiateResult> {
  const provider = await getActiveSsoProviderForTenant(tenantId)
  if (!provider) {
    return { ok: false, error: 'No active SSO provider configured for this institution' }
  }

  // Check if tenant is active
  const admin = createAdminClient()
  const { data: tenant } = await admin
    .from('tenants')
    .select('id, status')
    .eq('id', tenantId)
    .single()

  if (!tenant || tenant.status !== 'active') {
    return { ok: false, error: 'Institution portal is not active' }
  }

  // Staging / Mock Mode fallback for local testing & CI
  const isMock = process.env.SSO_MOCK_MODE === 'true' || process.env.VITEST === 'true'
  if (!provider.providerId || isMock) {
    const mockRedirectUrl = `${redirectTo}?code=mock_sso_code_${provider.id}&provider=saml`
    return { ok: true, url: mockRedirectUrl }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://auth.preciopana.com'
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY || ''

  try {
    const ssoRes = await fetch(`${supabaseUrl}/auth/v1/sso`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
      },
      body: JSON.stringify({
        provider_id: provider.providerId,
        redirect_to: redirectTo,
      }),
    })

    const location = ssoRes.headers.get('location')
    if ((ssoRes.status === 302 || ssoRes.status === 303) && location) {
      return { ok: true, url: location, providerId: provider.providerId }
    }
  } catch (err) {
    console.warn('[sso] Failed to initiate GoTrue SSO POST, falling back to direct URL', err)
  }

  const ssoUrl = `${supabaseUrl}/auth/v1/sso?provider_id=${encodeURIComponent(provider.providerId)}&redirect_to=${encodeURIComponent(redirectTo)}`
  return { ok: true, url: ssoUrl, providerId: provider.providerId }
}
