import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeHostname } from './hostname-validator'
import { buildDnsInstructions } from './dns-instructions'
import { getCloudflareSaasClient } from './cloudflare-adapter'
import { recordInstitutionAuditEvent } from '@/lib/institution/institution-service'
import type {
  TenantDomainRecord,
  DomainOperationResult,
  DomainVerificationResult,
  VerificationMetadata,
  DomainLifecycleStatus,
} from './types'

function mapRowToDomainRecord(row: {
  id: string
  tenant_id: string
  hostname: string
  domain_type: 'custom' | 'subdomain'
  provider: 'cloudflare_saas' | 'mock'
  provider_custom_hostname_id: string | null
  ownership_status: 'pending' | 'verified' | 'failed'
  dns_status: 'pending' | 'verified' | 'failed'
  ssl_status: 'pending_validation' | 'initializing' | 'active' | 'failed' | 'expired'
  status: DomainLifecycleStatus
  is_primary: boolean
  verification_metadata: unknown
  failure_reason: string | null
  created_at: string
  updated_at: string
  last_verified_at: string | null
}): TenantDomainRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    hostname: row.hostname,
    domainType: row.domain_type,
    provider: row.provider,
    providerCustomHostnameId: row.provider_custom_hostname_id,
    ownershipStatus: row.ownership_status,
    dnsStatus: row.dns_status,
    sslStatus: row.ssl_status,
    status: row.status,
    isPrimary: row.is_primary,
    verificationMetadata: (row.verification_metadata as VerificationMetadata) || {},
    failureReason: row.failure_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastVerifiedAt: row.last_verified_at,
  }
}

/**
 * Requests and registers a custom domain for an institution.
 */
export async function requestCustomDomain(
  tenantId: string,
  rawHostname: string,
  actor: { id: string; email?: string }
): Promise<DomainOperationResult> {
  const norm = normalizeHostname(rawHostname)
  if (!norm.ok) {
    return { ok: false, error: 'error' in norm ? norm.error : 'Invalid hostname' }
  }

  const hostname = norm.hostname
  const admin = createAdminClient()

  // Check if this hostname is already claimed in tenant_domains
  const { data: existing } = await admin
    .from('tenant_domains')
    .select('*')
    .ilike('hostname', hostname)
    .neq('status', 'removed')
    .maybeSingle()

  if (existing) {
    if (existing.tenant_id !== tenantId) {
      return { ok: false, error: 'This domain is already claimed by another institution' }
    }
    // Same tenant: return existing domain with instructions
    const record = mapRowToDomainRecord(existing)
    return {
      ok: true,
      domain: record,
      dnsInstructions: buildDnsInstructions(record.hostname, record.verificationMetadata),
    }
  }

  // Register with Cloudflare for SaaS
  const cfClient = getCloudflareSaasClient()
  let cfResponse
  try {
    cfResponse = await cfClient.createCustomHostname(hostname)
  } catch (err) {
    console.error('[custom-domains] Cloudflare registration failed:', err)
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to register domain with Cloudflare',
    }
  }

  const verificationMetadata: VerificationMetadata = {
    ownershipTxtName: cfResponse.ownershipVerification?.name,
    ownershipTxtValue: cfResponse.ownershipVerification?.value,
    sslTxtName: cfResponse.ssl.txtName,
    sslTxtValue: cfResponse.ssl.txtValue,
    verificationErrors: cfResponse.verificationErrors,
  }

  const ownershipStatus = cfResponse.ownershipVerification ? 'pending' : 'verified'
  const sslStatus = cfResponse.ssl.status
  const dnsStatus = 'pending'
  const lifecycleStatus: DomainLifecycleStatus =
    ownershipStatus === 'pending' ? 'pending_ownership' : 'pending_certificate'

  const { data: inserted, error: insertError } = await admin
    .from('tenant_domains')
    .insert({
      tenant_id: tenantId,
      hostname,
      domain_type: 'custom',
      provider: 'cloudflare_saas',
      provider_custom_hostname_id: cfResponse.id,
      ownership_status: ownershipStatus,
      dns_status: dnsStatus,
      ssl_status: sslStatus,
      status: lifecycleStatus,
      is_primary: false,
      verification_metadata: verificationMetadata as unknown as import('@/lib/database.types').Json,
    })
    .select('*')
    .single()

  if (insertError || !inserted) {
    console.error('[custom-domains] Failed to insert tenant domain:', insertError)
    return { ok: false, error: 'Failed to record domain in database' }
  }

  const record = mapRowToDomainRecord(inserted)
  const dnsInstructions = buildDnsInstructions(hostname, verificationMetadata)

  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'domain.requested',
    resourceType: 'domain',
    resourceId: record.id,
    details: { hostname, providerHostnameId: cfResponse.id },
  })

  return { ok: true, domain: record, dnsInstructions }
}

/**
 * Checks verification status with Cloudflare and updates lifecycle states.
 */
export async function verifyCustomDomain(
  domainId: string,
  actor: { id: string; email?: string }
): Promise<DomainVerificationResult> {
  const admin = createAdminClient()
  const { data: domainRow, error } = await admin
    .from('tenant_domains')
    .select('*')
    .eq('id', domainId)
    .single()

  if (error || !domainRow) {
    return { ok: false, error: 'Domain not found', changed: false, readyToActivate: false }
  }

  if (domainRow.status === 'removed' || domainRow.status === 'removing') {
    return { ok: false, error: 'Cannot verify a removed domain', changed: false, readyToActivate: false }
  }

  if (!domainRow.provider_custom_hostname_id) {
    return { ok: false, error: 'No provider custom hostname identifier attached', changed: false, readyToActivate: false }
  }

  const cfClient = getCloudflareSaasClient()
  let cfResponse
  try {
    cfResponse = await cfClient.getCustomHostname(domainRow.provider_custom_hostname_id)
  } catch (err) {
    console.error('[custom-domains] Verification fetch failed:', err)
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to query provider for status',
      changed: false,
      readyToActivate: false,
    }
  }

  const ownershipStatus = cfResponse.ownershipVerification ? 'pending' : 'verified'
  const sslStatus = cfResponse.ssl.status
  const dnsStatus = cfResponse.status === 'active' ? 'verified' : 'pending'

  let newLifecycleStatus: DomainLifecycleStatus = domainRow.status

  if (cfResponse.status === 'error' || cfResponse.ssl.status === 'failed') {
    newLifecycleStatus = 'failed'
  } else if (ownershipStatus === 'pending') {
    newLifecycleStatus = 'pending_ownership'
  } else if (sslStatus !== 'active') {
    newLifecycleStatus = 'pending_certificate'
  } else if (ownershipStatus === 'verified' && sslStatus === 'active') {
    // Both ownership & SSL active: ready for live traffic
    newLifecycleStatus = 'active'
  }

  const verificationMetadata: VerificationMetadata = {
    ownershipTxtName: cfResponse.ownershipVerification?.name,
    ownershipTxtValue: cfResponse.ownershipVerification?.value,
    sslTxtName: cfResponse.ssl.txtName,
    sslTxtValue: cfResponse.ssl.txtValue,
    verificationErrors: cfResponse.verificationErrors,
  }

  const failureReason = cfResponse.verificationErrors?.length
    ? cfResponse.verificationErrors.join('; ')
    : null

  const nowIso = new Date().toISOString()
  const updatePayload: Record<string, unknown> = {
    ownership_status: ownershipStatus,
    dns_status: dnsStatus,
    ssl_status: sslStatus,
    status: newLifecycleStatus,
    verification_metadata: verificationMetadata,
    failure_reason: failureReason,
    last_verified_at: nowIso,
    updated_at: nowIso,
  }

  // If newly became active and no other domain is primary, make it primary
  if (newLifecycleStatus === 'active' && domainRow.status !== 'active') {
    const { count: primaryCount } = await admin
      .from('tenant_domains')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', domainRow.tenant_id)
      .eq('is_primary', true)
      .neq('id', domainId)
      .neq('status', 'removed')

    if (!primaryCount || primaryCount === 0) {
      updatePayload.is_primary = true
    }
  }

  const { data: updated, error: updateError } = await admin
    .from('tenant_domains')
    .update(updatePayload)
    .eq('id', domainId)
    .select('*')
    .single()

  if (updateError || !updated) {
    return { ok: false, error: 'Failed to update domain verification state', changed: false, readyToActivate: false }
  }

  const record = mapRowToDomainRecord(updated)
  const isReady = record.ownershipStatus === 'verified' && record.sslStatus === 'active'
  const hasChanged = domainRow.status !== newLifecycleStatus || domainRow.ssl_status !== sslStatus

  await recordInstitutionAuditEvent({
    tenantId: record.tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: newLifecycleStatus === 'active' ? 'domain.activated' : 'domain.verified',
    resourceType: 'domain',
    resourceId: domainId,
    details: {
      hostname: record.hostname,
      status: newLifecycleStatus,
      sslStatus,
      ownershipStatus,
    },
  })

  return { ok: true, domain: record, changed: hasChanged, readyToActivate: isReady }
}

/**
 * Sets a verified, active custom domain as the primary domain for an institution.
 */
export async function setPrimaryDomain(
  tenantId: string,
  domainId: string,
  actor: { id: string; email?: string }
): Promise<DomainOperationResult> {
  const admin = createAdminClient()
  const { data: domain, error } = await admin
    .from('tenant_domains')
    .select('*')
    .eq('id', domainId)
    .eq('tenant_id', tenantId)
    .single()

  if (error || !domain) {
    return { ok: false, error: 'Domain not found' }
  }

  if (domain.status !== 'active' || domain.ssl_status !== 'active') {
    return { ok: false, error: 'Domain must have active SSL before it can be set as primary' }
  }

  // Update domain to primary (trigger handles demoting others and syncing tenants.domain)
  const { data: updated, error: updateError } = await admin
    .from('tenant_domains')
    .update({ is_primary: true, updated_at: new Date().toISOString() })
    .eq('id', domainId)
    .select('*')
    .single()

  if (updateError || !updated) {
    return { ok: false, error: 'Failed to set domain as primary' }
  }

  // Also ensure tenants.domain matches
  await admin
    .from('tenants')
    .update({ domain: domain.hostname.toLowerCase() })
    .eq('id', tenantId)

  const record = mapRowToDomainRecord(updated)
  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'domain.primary_updated',
    resourceType: 'domain',
    resourceId: domainId,
    details: { hostname: record.hostname },
  })

  return { ok: true, domain: record }
}

/**
 * Safely removes a custom domain, deactivating routing before detaching.
 */
export async function removeCustomDomain(
  domainId: string,
  actor: { id: string; email?: string }
): Promise<DomainOperationResult> {
  const admin = createAdminClient()
  const { data: domain, error } = await admin
    .from('tenant_domains')
    .select('*')
    .eq('id', domainId)
    .single()

  if (error || !domain) {
    return { ok: false, error: 'Domain not found' }
  }

  const tenantId = domain.tenant_id
  const wasPrimary = domain.is_primary

  // Deactivate routing first: mark as removing and not primary
  await admin
    .from('tenant_domains')
    .update({ status: 'removing', is_primary: false, updated_at: new Date().toISOString() })
    .eq('id', domainId)

  // Clear tenants.domain if it pointed to this hostname
  if (wasPrimary) {
    // Look for another active domain to fallback to
    const { data: alternate } = await admin
      .from('tenant_domains')
      .select('hostname')
      .eq('tenant_id', tenantId)
      .eq('status', 'active')
      .neq('id', domainId)
      .limit(1)
      .maybeSingle()

    await admin
      .from('tenants')
      .update({ domain: alternate?.hostname?.toLowerCase() || null })
      .eq('id', tenantId)
  }

  // Delete from Cloudflare for SaaS
  if (domain.provider_custom_hostname_id) {
    try {
      const cfClient = getCloudflareSaasClient()
      await cfClient.deleteCustomHostname(domain.provider_custom_hostname_id)
    } catch (cfErr) {
      console.warn('[custom-domains] Provider deletion reported warning:', cfErr)
    }
  }

  // Mark as removed (retains history and frees up the unique constraint)
  const { data: removed, error: removeError } = await admin
    .from('tenant_domains')
    .update({ status: 'removed', updated_at: new Date().toISOString() })
    .eq('id', domainId)
    .select('*')
    .single()

  if (removeError || !removed) {
    return { ok: false, error: 'Failed to update domain removal state' }
  }

  const record = mapRowToDomainRecord(removed)
  await recordInstitutionAuditEvent({
    tenantId,
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'domain.removed',
    resourceType: 'domain',
    resourceId: domainId,
    details: { hostname: record.hostname },
  })

  return { ok: true, domain: record }
}

/**
 * Returns all active/pending custom domains for an institution.
 */
export async function getTenantDomains(tenantId: string): Promise<TenantDomainRecord[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_domains')
    .select('*')
    .eq('tenant_id', tenantId)
    .neq('status', 'removed')
    .order('created_at', { ascending: false })

  if (error || !data) {
    return []
  }

  return data.map(mapRowToDomainRecord)
}

/**
 * Authoritative host-to-tenant resolution for proxy.ts.
 */
export async function resolveHostToTenant(
  hostname: string
): Promise<{ tenantId: string; status: string } | null> {
  const normalized = hostname.split(':')[0].toLowerCase().trim()
  if (!normalized) return null

  const admin = createAdminClient()

  // 1. Check verified active custom domains in tenant_domains
  const { data: customDomain } = await admin
    .from('tenant_domains')
    .select('tenant_id, status, ssl_status, tenants!inner(id, status)')
    .ilike('hostname', normalized)
    .eq('status', 'active')
    .eq('ssl_status', 'active')
    .maybeSingle()

  if (customDomain && customDomain.tenants) {
    const tenant = customDomain.tenants as unknown as { id: string; status: string }
    if (tenant.status === 'active') {
      return { tenantId: tenant.id, status: 'active' }
    }
    // Tenant is suspended or disabled -> fail closed
    return null
  }

  // 2. Fallback check against tenants.domain
  const { data: directTenant } = await admin
    .from('tenants')
    .select('id, status')
    .ilike('domain', normalized)
    .eq('status', 'active')
    .maybeSingle()

  if (directTenant) {
    return { tenantId: directTenant.id, status: directTenant.status }
  }

  return null
}
