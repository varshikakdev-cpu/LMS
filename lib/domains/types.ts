/**
 * Domain Management & Cloudflare for SaaS Types (Milestone 5 Slice 5.2).
 */

export type DomainLifecycleStatus =
  | 'requested'
  | 'pending_ownership'
  | 'pending_dns'
  | 'pending_certificate'
  | 'ready'
  | 'active'
  | 'failed'
  | 'suspended'
  | 'removing'
  | 'removed'

export type DomainOwnershipStatus = 'pending' | 'verified' | 'failed'
export type DomainDnsStatus = 'pending' | 'verified' | 'failed'
export type DomainSslStatus = 'pending_validation' | 'initializing' | 'active' | 'failed' | 'expired'

export interface DnsRecordInstruction {
  type: 'CNAME' | 'TXT'
  name: string
  value: string
  purpose: 'routing' | 'ownership_verification' | 'ssl_validation'
  description: string
}

export interface VerificationMetadata {
  ownershipTxtName?: string
  ownershipTxtValue?: string
  sslTxtName?: string
  sslTxtValue?: string
  cnameTarget?: string
  verificationErrors?: string[]
}

export interface TenantDomainRecord {
  id: string
  tenantId: string
  hostname: string
  domainType: 'custom' | 'subdomain'
  provider: 'cloudflare_saas' | 'mock'
  providerCustomHostnameId: string | null
  ownershipStatus: DomainOwnershipStatus
  dnsStatus: DomainDnsStatus
  sslStatus: DomainSslStatus
  status: DomainLifecycleStatus
  isPrimary: boolean
  verificationMetadata: VerificationMetadata
  failureReason: string | null
  createdAt: string
  updatedAt: string
  lastVerifiedAt: string | null
}

export interface CloudflareCustomHostnameResponse {
  id: string
  hostname: string
  status: 'active' | 'pending' | 'pending_validation' | 'error' | 'moved'
  ownershipVerification: {
    type: 'txt'
    name: string
    value: string
  } | null
  ssl: {
    id: string
    status: 'active' | 'pending_validation' | 'initializing' | 'failed'
    method: 'txt' | 'http'
    txtName?: string
    txtValue?: string
  }
  verificationErrors?: string[]
}

export interface DomainOperationResult {
  ok: boolean
  error?: string
  domain?: TenantDomainRecord
  dnsInstructions?: DnsRecordInstruction[]
}

export interface DomainVerificationResult {
  ok: boolean
  error?: string
  domain?: TenantDomainRecord
  changed: boolean
  readyToActivate: boolean
}
