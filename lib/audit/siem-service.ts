/**
 * SIEM Destination Management Service
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging & SIEM Export
 */

import { randomBytes } from 'crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Database } from '@/lib/database.types'
import { validateSiemEndpoint } from './ssrf-validator'
import type {
  SiemDestinationRecord,
  CreateSiemDestinationInput,
  SiemQueueMetrics,
  AuditCategory,
} from './types'

type DbSiemDestination = Database['public']['Tables']['tenant_siem_destinations']['Row']

function mapDbToDomain(row: DbSiemDestination): SiemDestinationRecord {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    destinationType: row.destination_type as SiemDestinationRecord['destinationType'],
    endpointUrl: row.endpoint_url,
    authType: row.auth_type as SiemDestinationRecord['authType'],
    authSecretMasked: row.auth_secret_encrypted ? '••••••••••••••••' : undefined,
    selectedCategories: (row.selected_categories as AuditCategory[]) || [],
    status: row.status as SiemDestinationRecord['status'],
    failureCount: row.failure_count,
    lastDeliveryAt: row.last_delivery_at,
    lastError: row.last_error,
    signingSecret: row.signing_secret,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * Creates a new SIEM export destination with SSRF validation and signing secret generation.
 */
export async function createSiemDestination(
  tenantId: string,
  input: CreateSiemDestinationInput
): Promise<SiemDestinationRecord> {
  // 1. SSRF and Endpoint Security Validation
  const validation = validateSiemEndpoint(input.endpointUrl)
  if (!validation.valid) {
    throw new Error(`SSRF Validation Failed: ${validation.reason}`)
  }

  // 2. Generate cryptographically strong HMAC signing secret (32 bytes hex)
  const signingSecret = randomBytes(32).toString('hex')

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_siem_destinations')
    .insert({
      tenant_id: tenantId,
      name: input.name.trim(),
      destination_type: input.destinationType || 'https_webhook',
      endpoint_url: input.endpointUrl.trim(),
      auth_type: input.authType || 'bearer_token',
      auth_secret_encrypted: input.authSecret ? input.authSecret.trim() : null,
      selected_categories: input.selectedCategories || ['auth', 'identity', 'domain', 'security'],
      status: 'active',
      signing_secret: signingSecret,
    })
    .select()
    .single()

  if (error || !data) {
    console.error('[siem-service] Failed to create SIEM destination:', error)
    throw new Error(`Failed to create SIEM destination: ${error?.message || 'Database error'}`)
  }

  return mapDbToDomain(data)
}

/**
 * Lists all SIEM export destinations for a tenant.
 */
export async function listSiemDestinations(
  tenantId: string
): Promise<SiemDestinationRecord[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_siem_destinations')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('[siem-service] Failed to list SIEM destinations:', error)
    throw new Error(`Failed to list SIEM destinations: ${error.message}`)
  }

  return (data || []).map(mapDbToDomain)
}

/**
 * Updates a SIEM export destination.
 */
export async function updateSiemDestination(
  id: string,
  tenantId: string,
  updates: Partial<CreateSiemDestinationInput & { status: 'active' | 'disabled' }>
): Promise<SiemDestinationRecord> {
  if (updates.endpointUrl) {
    const validation = validateSiemEndpoint(updates.endpointUrl)
    if (!validation.valid) {
      throw new Error(`SSRF Validation Failed: ${validation.reason}`)
    }
  }

  const patch: Database['public']['Tables']['tenant_siem_destinations']['Update'] = {
    updated_at: new Date().toISOString(),
  }

  if (updates.name) patch.name = updates.name.trim()
  if (updates.destinationType) patch.destination_type = updates.destinationType
  if (updates.endpointUrl) patch.endpoint_url = updates.endpointUrl.trim()
  if (updates.authType) patch.auth_type = updates.authType
  if (updates.authSecret) patch.auth_secret_encrypted = updates.authSecret.trim()
  if (updates.selectedCategories) patch.selected_categories = updates.selectedCategories
  if (updates.status) patch.status = updates.status

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('tenant_siem_destinations')
    .update(patch)
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .select()
    .single()

  if (error || !data) {
    console.error('[siem-service] Failed to update SIEM destination:', error)
    throw new Error(`Failed to update SIEM destination: ${error?.message || 'Not found'}`)
  }

  return mapDbToDomain(data)
}

/**
 * Deletes a SIEM destination and cleans up queue items.
 */
export async function deleteSiemDestination(id: string, tenantId: string): Promise<boolean> {
  const admin = createAdminClient()
  const { error } = await admin
    .from('tenant_siem_destinations')
    .delete()
    .eq('id', id)
    .eq('tenant_id', tenantId)

  if (error) {
    console.error('[siem-service] Failed to delete SIEM destination:', error)
    throw new Error(`Failed to delete SIEM destination: ${error.message}`)
  }

  return true
}

/**
 * Fetches queue health metrics for an institution.
 */
export async function getSiemQueueMetrics(tenantId: string): Promise<SiemQueueMetrics> {
  const admin = createAdminClient()

  const [pendingRes, deliveredRes, retryRes, deadRes] = await Promise.all([
    admin
      .from('tenant_siem_export_queue')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'pending'),
    admin
      .from('tenant_siem_export_queue')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'delivered'),
    admin
      .from('tenant_siem_export_queue')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'retry'),
    admin
      .from('tenant_siem_export_queue')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'dead_letter'),
  ])

  return {
    pendingCount: pendingRes.count ?? 0,
    deliveredCount: deliveredRes.count ?? 0,
    retryCount: retryRes.count ?? 0,
    deadLetterCount: deadRes.count ?? 0,
  }
}
