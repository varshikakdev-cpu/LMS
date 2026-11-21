/**
 * Hostname Normalization & Security Validation (Milestone 5 Slice 5.2).
 *
 * Implements strict RFC 1123 normalization, public suffix protection,
 * IP literal rejection, and platform namespace defense.
 */

export const PUBLIC_SUFFIXES: readonly string[] = [
  'com',
  'org',
  'net',
  'edu',
  'gov',
  'mil',
  'io',
  'co',
  'uk',
  'co.uk',
  'ac.uk',
  'gov.uk',
  'ca',
  'de',
  'fr',
  'es',
  'jp',
  'cn',
  'app',
  'dev',
  'tech',
  'academy',
  'university',
  'school',
  'institute',
  'vercel.app',
  'pages.dev',
  'github.io',
  'netlify.app',
  'fly.dev',
  'railway.app',
]

export const RESERVED_PLATFORM_HOSTS: readonly string[] = [
  'localhost',
  '127.0.0.1',
  'lvh.me',
  'lmsplatform.com',
  'preciopana.com',
]

const RFC1123_LABEL_REGEX = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4_REGEX = /^(\d{1,3}\.){3}\d{1,3}$/

export type HostnameValidationResult =
  | { ok: true; hostname: string }
  | { ok: false; error: string }

/**
 * Normalizes and validates an institution-submitted custom hostname.
 */
export function normalizeHostname(raw: unknown): HostnameValidationResult {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Hostname is required' }
  }

  let cleaned = raw.trim().toLowerCase()
  if (!cleaned) {
    return { ok: false, error: 'Hostname is required' }
  }

  // Strip protocol if user pasted a URL
  if (cleaned.startsWith('https://')) cleaned = cleaned.slice(8)
  if (cleaned.startsWith('http://')) cleaned = cleaned.slice(7)

  // Strip path, query string, or trailing slash
  const slashIdx = cleaned.indexOf('/')
  if (slashIdx !== -1) cleaned = cleaned.slice(0, slashIdx)

  const queryIdx = cleaned.indexOf('?')
  if (queryIdx !== -1) cleaned = cleaned.slice(0, queryIdx)

  // Reject IP literals (check IPv6 or IPv4 before port stripping)
  const colonCount = (cleaned.match(/:/g) || []).length
  if (colonCount >= 2 || cleaned.startsWith(':') || cleaned.startsWith('[') || IPV4_REGEX.test(cleaned)) {
    return { ok: false, error: 'IP address literals cannot be registered as custom domains' }
  }

  // Strip port (e.g. example.com:3000 -> example.com)
  const portIdx = cleaned.indexOf(':')
  if (portIdx !== -1) cleaned = cleaned.slice(0, portIdx)

  // Strip trailing dot (DNS root)
  if (cleaned.endsWith('.')) cleaned = cleaned.slice(0, -1)

  // Re-check IPv4 after port stripping (e.g. 192.168.1.1:8080)
  if (cleaned.includes(':') || IPV4_REGEX.test(cleaned)) {
    return { ok: false, error: 'IP address literals cannot be registered as custom domains' }
  }

  // Basic length checks
  if (cleaned.length < 4) {
    return { ok: false, error: 'Hostname must be at least 4 characters' }
  }
  if (cleaned.length > 253) {
    return { ok: false, error: 'Hostname cannot exceed 253 characters' }
  }

  // Reject wildcards
  if (cleaned.includes('*')) {
    return { ok: false, error: 'Wildcard hostnames are not supported' }
  }

  // Reject reserved platform hosts and platform subdomains
  const platformDomain = (process.env.NEXT_PUBLIC_PLATFORM_DOMAIN || 'lmsplatform.com')
    .split(':')[0]
    .toLowerCase()

  const allReservedRoots = [...RESERVED_PLATFORM_HOSTS, platformDomain]

  for (const root of allReservedRoots) {
    if (cleaned === root || cleaned.endsWith(`.${root}`)) {
      return { ok: false, error: 'Platform domains cannot be registered as custom hostnames' }
    }
  }

  if (cleaned.endsWith('.lvh.me') || cleaned.endsWith('.localhost')) {
    return { ok: false, error: 'Platform domains cannot be registered as custom hostnames' }
  }

  // Check labels
  const labels = cleaned.split('.')
  if (labels.length < 2) {
    return { ok: false, error: 'Hostname must contain a domain and top-level domain' }
  }

  // Reject if it is solely a public suffix / TLD
  if (PUBLIC_SUFFIXES.includes(cleaned)) {
    return { ok: false, error: 'Cannot register a top-level domain or public suffix' }
  }

  for (const label of labels) {
    if (!label) {
      return { ok: false, error: 'Hostname cannot contain empty labels or consecutive dots' }
    }
    if (label.length > 63) {
      return { ok: false, error: `Domain label "${label}" exceeds maximum length of 63 characters` }
    }
    if (!RFC1123_LABEL_REGEX.test(label)) {
      return {
        ok: false,
        error: `Invalid label "${label}": Labels must start and end with an alphanumeric character and contain only letters, numbers, and single hyphens`,
      }
    }
  }

  return { ok: true, hostname: cleaned }
}
