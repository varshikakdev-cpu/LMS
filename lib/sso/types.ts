/**
 * Enterprise Single Sign-On (SSO) & Federation Types
 * Milestone 5 Slice 5.3
 */

export type SsoProtocolType = 'saml' | 'oidc'

export type SsoProviderStatus =
  | 'requested'
  | 'pending_approval'
  | 'active'
  | 'disabled'
  | 'failed'
  | 'removed'

export type SsoProvisioningPolicy = 'invitation_only' | 'jit_student'

export interface SsoAttributeMapping {
  email: string
  firstName?: string
  lastName?: string
  groups?: string
}

export interface TenantSsoProviderRecord {
  id: string
  tenantId: string
  providerId: string | null
  providerName: string
  protocolType: SsoProtocolType
  issuer: string
  metadataUrl: string | null
  metadataXml: string | null
  emailDomains: string[]
  attributeMapping: SsoAttributeMapping
  provisioningPolicy: SsoProvisioningPolicy
  status: SsoProviderStatus
  failureReason: string | null
  lastVerifiedAt: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export interface RequestSsoProviderInput {
  providerName: string
  protocolType?: SsoProtocolType
  issuer: string
  metadataUrl?: string
  metadataXml?: string
  emailDomains: string[]
  attributeMapping?: Partial<SsoAttributeMapping>
  provisioningPolicy?: SsoProvisioningPolicy
}

export interface SsoOperationResult {
  ok: boolean
  error?: string
  provider?: TenantSsoProviderRecord
}

export interface SpMetadataDetails {
  entityId: string
  acsUrl: string
  nameIdFormat: string
  singleLogoutUrl?: string
  requiredAttributes: {
    name: string
    description: string
  }[]
}

export interface SsoInitiateResult {
  ok: boolean
  url?: string
  providerId?: string | null
  error?: string
}

export interface SsoProvisioningResult {
  ok: boolean
  role?: 'student' | 'teacher' | 'admin'
  error?: 'sso_not_provisioned' | 'seat_quota_exceeded' | 'member_suspended' | 'tenant_suspended' | 'internal_error'
  membershipId?: string
}
