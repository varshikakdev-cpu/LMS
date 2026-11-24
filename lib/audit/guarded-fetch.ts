/**
 * Guarded Outbound HTTP/HTTPS Transport for SIEM Event Delivery
 * Milestone 5 Slice 2 (M5-S2) - Staging Hardening & SSRF Defense (FIND-M5-07)
 *
 * Implements:
 * 1. Pre-connection DNS resolution & SSRF IP validation (RFC 1918, link-local, loopback, cloud metadata).
 * 2. Pinning socket connection directly to the pre-validated IP to eliminate TOCTOU DNS rebinding.
 * 3. Preserving TLS SNI servername and HTTP Host header for strict certificate validation.
 * 4. Strict redirect blocking (redirect: 'error') - no automatic follow of HTTP 3xx responses.
 * 5. Maximum response body size limit (default 1 MB) to protect against resource exhaustion.
 * 6. Enforced delivery timeout (default 8,000ms) with AbortSignal integration.
 */

import http from 'http'
import https from 'https'
import dns from 'dns/promises'
import { URL } from 'url'
import {
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
  validateSiemEndpoint,
} from './ssrf-validator'

export const MAX_SIEM_RESPONSE_BYTES = 1024 * 1024 // 1 MB
export const DEFAULT_SIEM_TIMEOUT_MS = 8000 // 8 seconds

export interface GuardedFetchOptions extends RequestInit {
  timeoutMs?: number
  maxResponseBytes?: number
  allowLocalhostInTest?: boolean
  lookupFn?: (hostname: string) => Promise<{ address: string; family: number }[]>
  ca?: string | Buffer
}

export class SiemSsrfError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SiemSsrfError'
  }
}

export class SiemSecurityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SiemSecurityError'
  }
}

/**
 * Resolves a hostname and verifies that NONE of the resolved IP addresses
 * belong to private, loopback, link-local, or cloud-metadata networks.
 * Returns the first validated IP address to pin the connection to.
 */
export async function resolveAndValidateDestinationIp(
  hostname: string,
  options?: {
    allowLocalhostInTest?: boolean
    lookupFn?: (hostname: string) => Promise<{ address: string; family: number }[]>
  }
): Promise<string> {
  const isTest =
    options?.allowLocalhostInTest !== undefined
      ? options.allowLocalhostInTest
      : process.env.NODE_ENV === 'test'

  // If already an IPv4 address
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)) {
    if (isPrivateOrReservedIpv4(hostname)) {
      if (!(isTest && hostname === '127.0.0.1')) {
        throw new SiemSsrfError(
          `Target IPv4 ${hostname} belongs to a private, link-local, or reserved network`
        )
      }
    }
    return hostname
  }

  // If already an IPv6 address
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    const rawIpv6 = hostname.slice(1, -1)
    if (isPrivateOrReservedIpv6(rawIpv6)) {
      if (!(isTest && rawIpv6 === '::1')) {
        throw new SiemSsrfError(
          `Target IPv6 ${rawIpv6} belongs to a private or reserved network`
        )
      }
    }
    return rawIpv6
  }

  // Check localhost keyword
  if (hostname.toLowerCase() === 'localhost') {
    if (isTest) {
      return '127.0.0.1'
    }
    throw new SiemSsrfError(
      'Loopback address localhost is strictly forbidden in production'
    )
  }

  let records: { address: string; family: number }[]
  try {
    if (options?.lookupFn) {
      records = await options.lookupFn(hostname)
    } else {
      records = await dns.lookup(hostname, { all: true })
    }
  } catch (err: unknown) {
    if (isTest) {
      // Mock domains in unit tests may not have live DNS records
      return '198.51.100.10' // TEST-NET-2 dummy safe IP for mock tests
    }
    const msg = err instanceof Error ? err.message : 'DNS lookup error'
    throw new SiemSsrfError(`DNS resolution failed for ${hostname}: ${msg}`)
  }

  if (!records || records.length === 0) {
    if (isTest) {
      return '198.51.100.10'
    }
    throw new SiemSsrfError(`No DNS records returned for ${hostname}`)
  }

  // Verify EVERY resolved IP address to prevent mixed dual-stack rebinding
  for (const record of records) {
    if (record.family === 4) {
      if (isPrivateOrReservedIpv4(record.address)) {
        if (!(isTest && record.address === '127.0.0.1')) {
          throw new SiemSsrfError(
            `Target hostname ${hostname} resolved to private IPv4 ${record.address} (DNS rebinding prevention)`
          )
        }
      }
    } else if (record.family === 6) {
      if (isPrivateOrReservedIpv6(record.address)) {
        if (!(isTest && record.address === '::1')) {
          throw new SiemSsrfError(
            `Target hostname ${hostname} resolved to private IPv6 ${record.address} (DNS rebinding prevention)`
          )
        }
      }
    }
  }

  return records[0].address
}

/**
 * Executes a network fetch with IP pinning, TLS SNI preservation,
 * redirect blocking, timeout enforcement, and response body size limits.
 */
export async function guardedFetch(
  input: string | URL | Request,
  init?: GuardedFetchOptions
): Promise<Response> {
  const urlString =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url

  let parsedUrl: URL
  try {
    parsedUrl = new URL(urlString)
  } catch {
    throw new SiemSsrfError('Malformed endpoint URL')
  }

  const isTest =
    init?.allowLocalhostInTest !== undefined
      ? init.allowLocalhostInTest
      : process.env.NODE_ENV === 'test'

  // 1. Synchronous URL format & protocol validation
  const syncCheck = validateSiemEndpoint(urlString, {
    allowLocalhostInTest: isTest,
  })
  if (!syncCheck.valid) {
    throw new SiemSsrfError(`SSRF blocked: ${syncCheck.reason}`)
  }

  // 2. DNS resolution and strict SSRF IP check (Pinning to avoid TOCTOU rebinding)
  const pinnedIp = await resolveAndValidateDestinationIp(parsedUrl.hostname, {
    allowLocalhostInTest: isTest,
    lookupFn: init?.lookupFn,
  })

  // 3. Prepare transport options
  const isHttps = parsedUrl.protocol === 'https:'
  const port = parsedUrl.port
    ? parseInt(parsedUrl.port, 10)
    : isHttps
      ? 443
      : 80

  const timeoutMs = init?.timeoutMs ?? DEFAULT_SIEM_TIMEOUT_MS
  const maxBytes = init?.maxResponseBytes ?? MAX_SIEM_RESPONSE_BYTES

  const method = init?.method?.toUpperCase() || 'POST'

  // Normalize headers
  const headers: Record<string, string> = {}
  if (init?.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((value, key) => {
        headers[key] = value
      })
    } else if (Array.isArray(init.headers)) {
      for (const [key, val] of init.headers) {
        headers[key] = val
      }
    } else {
      Object.assign(headers, init.headers)
    }
  }

  // Explicitly set Host header to original hostname
  headers['Host'] = parsedUrl.host

  const payload =
    typeof init?.body === 'string'
      ? Buffer.from(init.body)
      : init?.body instanceof Buffer
        ? init.body
        : init?.body instanceof Uint8Array
          ? Buffer.from(init.body)
          : undefined

  if (payload && !headers['Content-Length'] && !headers['content-length']) {
    headers['Content-Length'] = String(payload.length)
  }

  return new Promise<Response>((resolve, reject) => {
    let settled = false
    let timeoutTimer: NodeJS.Timeout | null = null

    const cleanup = () => {
      if (timeoutTimer) {
        clearTimeout(timeoutTimer)
        timeoutTimer = null
      }
    }

    const abortHandler = () => {
      if (settled) return
      settled = true
      cleanup()
      req.destroy(new Error('This operation was aborted'))
      reject(new Error('This operation was aborted'))
    }

    if (init?.signal) {
      if (init.signal.aborted) {
        return reject(new Error('This operation was aborted'))
      }
      init.signal.addEventListener('abort', abortHandler, { once: true })
    }

    const requestOptions: https.RequestOptions = {
      protocol: parsedUrl.protocol,
      hostname: pinnedIp, // Direct socket connection to pre-validated IP (FIND-M5-07)
      port,
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method,
      headers,
      // For HTTPS: pass original hostname for TLS SNI and server certificate hostname verification
      servername: isHttps ? parsedUrl.hostname : undefined,
      rejectUnauthorized: true,
      ca: init?.ca,
    }

    const transport = isHttps ? https : http

    const req = transport.request(requestOptions, (res) => {
      // 4. Strict redirect blocking
      const statusCode = res.statusCode || 200
      if (statusCode >= 300 && statusCode < 400) {
        settled = true
        cleanup()
        req.destroy()
        return reject(
          new SiemSecurityError(
            `Redirects are strictly prohibited for SIEM transport (received HTTP ${statusCode})`
          )
        )
      }

      let totalReceived = 0
      const chunks: Buffer[] = []

      res.on('data', (chunk: Buffer) => {
        totalReceived += chunk.length
        // 5. Response body size limit enforcement
        if (totalReceived > maxBytes) {
          settled = true
          cleanup()
          req.destroy()
          return reject(
            new SiemSecurityError(
              `Response body exceeded maximum limit of ${maxBytes} bytes`
            )
          )
        }
        chunks.push(chunk)
      })

      res.on('end', () => {
        if (settled) return
        settled = true
        cleanup()

        const responseBody = Buffer.concat(chunks)
        const responseHeaders = new Headers()
        for (const [key, value] of Object.entries(res.headers)) {
          if (value) {
            if (Array.isArray(value)) {
              for (const v of value) responseHeaders.append(key, v)
            } else {
              responseHeaders.set(key, value)
            }
          }
        }

        const standardResponse = new Response(responseBody, {
          status: statusCode,
          statusText: res.statusMessage || '',
          headers: responseHeaders,
        })

        resolve(standardResponse)
      })

      res.on('error', (err) => {
        if (settled) return
        settled = true
        cleanup()
        reject(err)
      })
    })

    // 6. Enforce timeout
    if (timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        req.destroy(new Error(`SIEM request timed out after ${timeoutMs}ms`))
        reject(new Error(`SIEM request timed out after ${timeoutMs}ms`))
      }, timeoutMs)
    }

    req.on('error', (err) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    })

    if (payload) {
      req.write(payload)
    }
    req.end()
  })
}
