/**
 * SSRF (Server-Side Request Forgery) Validator for SIEM Export Endpoints
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging
 *
 * Enforces:
 * 1. Scheme restriction: HTTPS required (HTTP allowed only in test/local dev environment)
 * 2. Cloud metadata defense: Blocks 169.254.169.254, metadata.google.internal, etc.
 * 3. Private IP defense: RFC 1918 (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16)
 * 4. Loopback defense: 127.0.0.0/8, ::1, localhost (unless explicitly allowed in test)
 * 5. Port restriction: Only standard web/SIEM ports (443, 8443, 8088, 9200, 4318, 4317; 80 in dev/test)
 */

export interface SsrfValidationResult {
  valid: boolean
  reason?: string
}

// Allowed destination ports for SIEM webhook integration
const ALLOWED_PORTS = new Set(['443', '8443', '8088', '9200', '4318', '4317'])

// Blocked hostnames specifically used by cloud providers for instance metadata
const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.internal',
  'instance-data',
  '169.254.169.254',
  'metadata',
  'wpad',
  'localhost.localdomain',
])

/**
 * Checks if an IPv4 string falls into private, loopback, or reserved ranges.
 */
export function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => parseInt(p, 10))
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return true // Invalid format treated as unsafe
  }

  const [a, b, c] = parts

  // 0.0.0.0/8 (Current network)
  if (a === 0) return true

  // 10.0.0.0/8 (Private)
  if (a === 10) return true

  // 100.64.0.0/10 (Carrier-grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true

  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true

  // 169.254.0.0/16 (Link-local / Cloud metadata)
  if (a === 169 && b === 254) return true

  // 172.16.0.0/12 (Private: 172.16.0.0 - 172.31.255.255)
  if (a === 172 && b >= 16 && b <= 31) return true

  // 192.0.0.0/24 (IETF Protocol Assignments)
  if (a === 192 && b === 0 && c === 0) return true

  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && c === 2) return true

  // 192.168.0.0/16 (Private)
  if (a === 192 && b === 168) return true

  // 198.18.0.0/15 (Benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true

  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true

  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true

  // 224.0.0.0/4 (Multicast)
  if (a >= 224 && a <= 239) return true

  // 240.0.0.0/4 (Reserved)
  if (a >= 240) return true

  return false
}

/**
 * Checks if an IPv6 address is loopback, unique local, link-local, or IPv4-mapped private.
 */
export function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().trim()

  // Loopback & unspecified
  if (normalized === '::1' || normalized === '::') return true

  // Unique local address fc00::/7
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true

  // Link-local unicast fe80::/10
  if (
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb')
  ) {
    return true
  }

  // IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
  if (normalized.includes('::ffff:')) {
    const ipv4Part = normalized.split('::ffff:')[1]
    if (ipv4Part && isPrivateOrReservedIpv4(ipv4Part)) {
      return true
    }
  }

  return false
}

/**
 * Validates a destination URL against SSRF and network isolation constraints.
 */
export function validateSiemEndpoint(
  urlString: string,
  options?: { allowLocalhostInTest?: boolean }
): SsrfValidationResult {
  if (!urlString || typeof urlString !== 'string') {
    return { valid: false, reason: 'Endpoint URL is required' }
  }

  let parsed: URL
  try {
    parsed = new URL(urlString)
  } catch {
    return { valid: false, reason: 'Malformed endpoint URL' }
  }

  const isTest =
    options?.allowLocalhostInTest !== undefined
      ? options.allowLocalhostInTest
      : process.env.NODE_ENV === 'test'

  // Protocol check: Only HTTPS allowed (HTTP permitted for localhost during automated testing)
  if (parsed.protocol === 'http:') {
    const isLocalhost =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
    if (!isTest || !isLocalhost) {
      return {
        valid: false,
        reason: 'Insecure protocol: HTTPS is required for production SIEM export',
      }
    }
  } else if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      reason: `Unsupported protocol ${parsed.protocol}. Only HTTPS is permitted.`,
    }
  }

  const hostname = parsed.hostname.toLowerCase()

  // Cloud metadata hostname check
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return {
      valid: false,
      reason: 'Target host is a restricted cloud metadata address',
    }
  }

  // Check localhost / loopback
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
    if (!isTest) {
      return {
        valid: false,
        reason: 'Loopback address localhost is strictly forbidden in production',
      }
    }
  }

  // Check IPv4 addresses
  const ipv4Match = hostname.match(/^(\d{1,3}\.){3}\d{1,3}$/)
  if (ipv4Match) {
    if (isPrivateOrReservedIpv4(hostname)) {
      if (!(isTest && (hostname === '127.0.0.1'))) {
        return {
          valid: false,
          reason: `Target IP ${hostname} belongs to a private, link-local, or reserved network`,
        }
      }
    }
  }

  // Check IPv6 addresses (enclosed in brackets in URLs: [::1])
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    const rawIpv6 = hostname.slice(1, -1)
    if (isPrivateOrReservedIpv6(rawIpv6)) {
      if (!(isTest && rawIpv6 === '::1')) {
        return {
          valid: false,
          reason: `Target IPv6 ${rawIpv6} belongs to a private or reserved network`,
        }
      }
    }
  }

  // Port check
  const allowLocalhost = Boolean(options?.allowLocalhostInTest)
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80')
  if (!ALLOWED_PORTS.has(port)) {
    const isAllowedTestPort =
      isTest && (port === '80' || port === '3000' || port === '8080' || allowLocalhost)
    if (!isAllowedTestPort) {
      return {
        valid: false,
        reason: `Target port ${port} is not permitted for SIEM webhook delivery`,
      }
    }
  }

  return { valid: true }
}

/**
 * Asynchronously validates destination URL and resolves DNS to protect against DNS rebinding (FIND-M5-07).
 */
export async function validateSiemEndpointDns(
  urlString: string,
  options?: { allowLocalhostInTest?: boolean }
): Promise<SsrfValidationResult> {
  const syncCheck = validateSiemEndpoint(urlString, options)
  if (!syncCheck.valid) return syncCheck

  const isTest =
    options?.allowLocalhostInTest !== undefined
      ? options.allowLocalhostInTest
      : process.env.NODE_ENV === 'test'

  try {
    const parsed = new URL(urlString)
    const hostname = parsed.hostname.toLowerCase()

    // If it's already an IP address, the synchronous check was authoritative
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname.startsWith('[')) {
      return { valid: true }
    }

    if (hostname === 'localhost') {
      if (isTest) return { valid: true }
      return { valid: false, reason: 'Loopback address localhost is strictly forbidden in production' }
    }

    // Resolve all DNS records (A and AAAA)
    let records
    try {
      const dns = await import('dns')
      records = await dns.promises.lookup(hostname, { all: true })
    } catch (err: unknown) {
      if (isTest) {
        // In test environments, fictitious mock hostnames (e.g. siem.college.edu) won't resolve.
        return { valid: true }
      }
      const msg = err instanceof Error ? err.message : 'DNS lookup error'
      return { valid: false, reason: `DNS lookup failed for destination: ${msg}` }
    }

    if (!records || records.length === 0) {
      if (isTest) return { valid: true }
      return { valid: false, reason: `DNS resolution failed for ${hostname}` }
    }

    for (const record of records) {
      if (record.family === 4) {
        if (isPrivateOrReservedIpv4(record.address)) {
          if (!(isTest && record.address === '127.0.0.1')) {
            return {
              valid: false,
              reason: `Target hostname ${hostname} resolved to private IP ${record.address} (DNS rebinding prevention)`,
            }
          }
        }
      } else if (record.family === 6) {
        if (isPrivateOrReservedIpv6(record.address)) {
          if (!(isTest && record.address === '::1')) {
            return {
              valid: false,
              reason: `Target hostname ${hostname} resolved to private IPv6 ${record.address} (DNS rebinding prevention)`,
            }
          }
        }
      }
    }

    return { valid: true }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'DNS lookup error'
    return { valid: false, reason: `DNS lookup failed for destination: ${msg}` }
  }
}

