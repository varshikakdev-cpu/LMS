/**
 * Enterprise Audit Logging, Compliance Controls & SIEM Export Types
 * Milestone 5 Slice 5.4
 */

export type AuditCategory =
  | 'auth'
  | 'identity'
  | 'domain'
  | 'course'
  | 'assessment'
  | 'credential'
  | 'security'
  | 'billing'
  | 'admin'

export type AuditOutcome = 'success' | 'failure' | 'denied'

export type ActorType = 'user' | 'admin' | 'super_admin' | 'system'

export type DataClassification = 'confidential' | 'internal' | 'public'

export interface EnterpriseAuditEvent {
  id: string
  schemaVersion: number
  tenantId: string
  category: AuditCategory
  action: string
  actorId: string | null
  actorEmail: string | null
  actorType: ActorType
  resourceType: string
  resourceId: string | null
  outcome: AuditOutcome
  reason: string | null
  correlationId: string | null
  traceId: string | null
  sourceComponent: string
  details: Record<string, unknown>
  ipAddress: string | null
  userAgent: string | null
  integrityHash: string
  previousHash: string | null
  sequenceNumber: number
  classification: DataClassification
  createdAt: string
}

export interface RecordAuditEventInput {
  tenantId: string
  category: AuditCategory
  action: string
  actorId?: string | null
  actorEmail?: string | null
  actorType?: ActorType
  resourceType: string
  resourceId?: string | null
  outcome?: AuditOutcome
  reason?: string | null
  correlationId?: string | null
  traceId?: string | null
  sourceComponent?: string
  details?: Record<string, unknown>
  ipAddress?: string | null
  userAgent?: string | null
  classification?: DataClassification
}

export interface AuditEventFilters {
  category?: AuditCategory
  action?: string
  actorId?: string
  outcome?: AuditOutcome
  correlationId?: string
  startDate?: string
  endDate?: string
  search?: string
  limit?: number
  offset?: number
}

export interface PaginatedAuditEvents {
  events: EnterpriseAuditEvent[]
  total: number
  hasMore: boolean
}

export type SiemDestinationType =
  | 'https_webhook'
  | 'opentelemetry'
  | 'splunk_hec'
  | 'sentinel'
  | 'elastic'

export type SiemAuthType = 'bearer_token' | 'api_key' | 'basic' | 'none'

export interface SiemDestinationRecord {
  id: string
  tenantId: string
  name: string
  destinationType: SiemDestinationType
  endpointUrl: string
  authType: SiemAuthType
  authSecretMasked?: string
  selectedCategories: AuditCategory[]
  status: 'active' | 'disabled' | 'failing'
  failureCount: number
  lastDeliveryAt: string | null
  lastError: string | null
  signingSecret: string
  createdAt: string
  updatedAt: string
}

export interface CreateSiemDestinationInput {
  name: string
  destinationType?: SiemDestinationType
  endpointUrl: string
  authType?: SiemAuthType
  authSecret?: string
  selectedCategories?: AuditCategory[]
}

export interface SiemQueueItem {
  id: string
  tenantId: string
  destinationId: string
  eventId: string
  status: 'pending' | 'delivered' | 'retry' | 'dead_letter'
  attempts: number
  nextRetryAt: string
  lastError: string | null
  createdAt: string
  deliveredAt: string | null
}

export interface SiemDeliveryResult {
  ok: boolean
  statusCode?: number
  error?: string
  retryable?: boolean
}

export interface SiemQueueMetrics {
  pendingCount: number
  deliveredCount: number
  retryCount: number
  deadLetterCount: number
}
