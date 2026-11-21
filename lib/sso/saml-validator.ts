/**
 * SAML 2.0 & Identity Provider Validation Utilities
 * Milestone 5 Slice 5.3
 */

import { RESERVED_PLATFORM_HOSTS } from '@/lib/domains/hostname-validator'

const EMAIL_DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/

export interface SsoValidationResult {
  ok: boolean
  error?: string
  sanitizedDomains?: string[]
}

/**
 * Validates an identity provider issuer (EntityID).
 * SAML EntityIDs are typically URIs (e.g., https://sts.windows.net/... or urn:...)
 */
export function validateIssuer(rawIssuer: unknown): { ok: boolean; issuer?: string; error?: string } {
  if (typeof rawIssuer !== 'string' || !rawIssuer.trim()) {
    return { ok: false, error: 'Issuer (EntityID) is required' }
  }

  const cleaned = rawIssuer.trim()
  if (cleaned.length < 5 || cleaned.length > 512) {
    return { ok: false, error: 'Issuer must be between 5 and 512 characters' }
  }

  // Must start with http://, https://, or urn:
  if (!cleaned.startsWith('https://') && !cleaned.startsWith('http://') && !cleaned.startsWith('urn:')) {
    return { ok: false, error: 'Issuer must be a valid URI (https://, http://, or urn:)' }
  }

  return { ok: true, issuer: cleaned }
}

/**
 * Validates an IdP metadata URL.
 * Enforces HTTPS to prevent man-in-the-middle metadata tampering.
 */
export function validateMetadataUrl(rawUrl: unknown): { ok: boolean; url?: string; error?: string } {
  if (rawUrl === undefined || rawUrl === null || rawUrl === '') {
    return { ok: true, url: undefined }
  }

  if (typeof rawUrl !== 'string') {
    return { ok: false, error: 'Metadata URL must be a string' }
  }

  const cleaned = rawUrl.trim()
  try {
    const parsed = new URL(cleaned)
    const isDev = process.env.NODE_ENV === 'development' || process.env.VITEST === 'true'
    if (parsed.protocol !== 'https:' && !(isDev && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))) {
      return { ok: false, error: 'Metadata URL must use HTTPS to protect signing certificates' }
    }
    return { ok: true, url: cleaned }
  } catch {
    return { ok: false, error: 'Invalid Metadata URL format' }
  }
}

/**
 * Sanitizes and validates a list of institutional email domains.
 * Rejects platform hosts and public free-mail domains (e.g. gmail.com, yahoo.com).
 */
export const FORBIDDEN_PUBLIC_DOMAINS: readonly string[] = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'icloud.com',
  'protonmail.com',
  'mail.com',
  'aol.com',
]

export function validateEmailDomains(rawDomains: unknown): SsoValidationResult {
  if (!Array.isArray(rawDomains) || rawDomains.length === 0) {
    return { ok: false, error: 'At least one institutional email domain is required' }
  }

  const cleanedSet = new Set<string>()

  for (const item of rawDomains) {
    if (typeof item !== 'string') continue
    const cleaned = item.trim().toLowerCase()
    if (!cleaned) continue

    // Reject public webmail providers
    if (FORBIDDEN_PUBLIC_DOMAINS.includes(cleaned)) {
      return { ok: false, error: `Public email domain "${cleaned}" cannot be registered for institutional SSO` }
    }

    // Reject platform hosts
    for (const reserved of RESERVED_PLATFORM_HOSTS) {
      if (cleaned === reserved || cleaned.endsWith('.' + reserved)) {
        return { ok: false, error: `Platform domain "${cleaned}" cannot be registered for institutional SSO` }
      }
    }

    // Format check
    if (!EMAIL_DOMAIN_REGEX.test(cleaned)) {
      return { ok: false, error: `Invalid domain format: "${cleaned}"` }
    }

    cleanedSet.add(cleaned)
  }

  if (cleanedSet.size === 0) {
    return { ok: false, error: 'At least one valid institutional email domain is required' }
  }

  return { ok: true, sanitizedDomains: Array.from(cleanedSet) }
}
