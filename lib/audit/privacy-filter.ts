/**
 * Privacy Filter & Sensitive Field Sanitization
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging
 *
 * Enforces:
 * 1. CRLF / Log Injection defense (CWE-117)
 * 2. Sensitive key & value redaction (passwords, tokens, keys, SAML assertions)
 * 3. Payload size truncation (DoS mitigation)
 */

const SENSITIVE_KEY_PATTERN =
  /(?:password|passwd|secret|private[_-]?key|api[_-]?key|access[_-]?token|refresh[_-]?token|saml[_-]?response|assertion|card[_-]?number|cvv|ssn|client[_-]?secret|authorization|(?:^|[_-])auth[_-]?token|(?:^|[_-])token(?:$|[_-])|(?:^|[_-])bearer(?:$|[_-])|(?:^|[_-])credential(?:$|[_-]))/i

const REDACTED_VALUE = '[REDACTED]'
const MAX_STRING_LENGTH = 4096
const MAX_DETAILS_BYTES = 32 * 1024 // 32 KB

/**
 * Strips carriage returns, line feeds, and ASCII control characters to prevent log injection.
 */
export function sanitizeLogString(val: string | null | undefined): string | null {
  if (val === null || val === undefined) return null
  // Replace CRLF and control characters (ASCII 0x00-0x1F, 0x7F-0x9F) with spaces or strip them
  const cleaned = val
    .replace(/[\r\n\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]+/g, ' ')
    .trim()
  if (cleaned.length > MAX_STRING_LENGTH) {
    return cleaned.slice(0, MAX_STRING_LENGTH) + '...[TRUNCATED]'
  }
  return cleaned
}

/**
 * Recursively redacts sensitive keys and values from details payloads.
 */
export function redactSensitiveData(data: unknown, depth = 0): unknown {
  if (depth > 10) return '[MAX_DEPTH_EXCEEDED]'
  if (data === null || data === undefined) return data

  if (typeof data === 'string') {
    // Check if the string itself appears to be a raw SAML assertion or PEM private key
    if (data.includes('-----BEGIN PRIVATE KEY-----') || data.includes('-----BEGIN RSA PRIVATE KEY-----')) {
      return REDACTED_VALUE
    }
    if (data.includes('<samlp:Response') || data.includes('<saml2p:Response') || data.includes('<saml:Assertion')) {
      return REDACTED_VALUE
    }
    // Truncate overly long strings
    if (data.length > MAX_STRING_LENGTH) {
      return data.slice(0, MAX_STRING_LENGTH) + '...[TRUNCATED]'
    }
    return data
  }

  if (Array.isArray(data)) {
    return data.map((item) => redactSensitiveData(item, depth + 1))
  }

  if (typeof data === 'object') {
    const sanitizedObj: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitizedObj[key] = REDACTED_VALUE
      } else {
        sanitizedObj[key] = redactSensitiveData(value, depth + 1)
      }
    }
    return sanitizedObj
  }

  return data
}

/**
 * Sanitizes and bounds the details dictionary before audit ingestion.
 */
export function sanitizeAuditDetails(details?: Record<string, unknown>): Record<string, unknown> {
  if (!details || typeof details !== 'object') {
    return {}
  }

  const redacted = redactSensitiveData(details) as Record<string, unknown>

  // Check payload size
  try {
    const serialized = JSON.stringify(redacted)
    if (serialized.length > MAX_DETAILS_BYTES) {
      return {
        _warning: 'Payload exceeded 32KB limit and was truncated',
        _truncated: true,
        preview: serialized.slice(0, 1024),
      }
    }
  } catch {
    return { _error: 'Unserializable details payload' }
  }

  return redacted
}
