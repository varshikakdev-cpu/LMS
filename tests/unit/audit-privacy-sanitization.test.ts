/**
 * Privacy Sanitization & Log Injection Defense Tests
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging
 */

import { describe, it, expect } from 'vitest'
import {
  sanitizeLogString,
  redactSensitiveData,
  sanitizeAuditDetails,
} from '@/lib/audit/privacy-filter'

describe('Enterprise Audit Privacy & Sanitization Engine', () => {
  describe('sanitizeLogString (CRLF / Log Injection Defense)', () => {
    it('returns null for null or undefined input', () => {
      expect(sanitizeLogString(null)).toBeNull()
      expect(sanitizeLogString(undefined)).toBeNull()
    })

    it('strips CRLF and newlines to prevent log injection', () => {
      const malicious = 'user.login\r\n2026-11-21 ADMIN LOG FORGERY: injected=true'
      const sanitized = sanitizeLogString(malicious)
      expect(sanitized).not.toContain('\r')
      expect(sanitized).not.toContain('\n')
      expect(sanitized).toBe('user.login 2026-11-21 ADMIN LOG FORGERY: injected=true')
    })

    it('strips non-printable ASCII control characters', () => {
      const withControls = 'action\x00\x07\x1b[31m dangerous'
      const sanitized = sanitizeLogString(withControls)
      expect(sanitized).not.toContain('\x00')
      expect(sanitized).not.toContain('\x07')
      expect(sanitized).toContain('action')
      expect(sanitized).toContain('dangerous')
    })

    it('truncates excessively long strings to mitigate DoS', () => {
      const hugeString = 'A'.repeat(5000)
      const sanitized = sanitizeLogString(hugeString)
      expect(sanitized!.length).toBeLessThanOrEqual(4096 + 15)
      expect(sanitized).toContain('...[TRUNCATED]')
    })
  })

  describe('redactSensitiveData (Credential & Secret Redaction)', () => {
    it('redacts sensitive keys in flat objects', () => {
      const input = {
        userId: '12345',
        password: 'SuperSecretPassword!123',
        api_key: 'sk_live_abcdef123456',
        access_token: 'jwt.token.here',
        refreshToken: 'refresh.token.here',
        userRole: 'admin',
      }

      const redacted = redactSensitiveData(input) as Record<string, unknown>
      expect(redacted.userId).toBe('12345')
      expect(redacted.userRole).toBe('admin')
      expect(redacted.password).toBe('[REDACTED]')
      expect(redacted.api_key).toBe('[REDACTED]')
      expect(redacted.access_token).toBe('[REDACTED]')
      expect(redacted.refreshToken).toBe('[REDACTED]')
    })

    it('redacts sensitive keys in deeply nested objects and arrays', () => {
      const input = {
        tenant: 'tenant-1',
        authConfig: {
          saml: {
            client_secret: 'secret-val',
            allowedDomains: ['example.edu'],
          },
          tokens: [
            { id: 1, token: 'token-val-1' },
            { id: 2, token: 'token-val-2' },
          ],
        },
      }

      const redacted = redactSensitiveData(input) as any
      expect(redacted.tenant).toBe('tenant-1')
      expect(redacted.authConfig.saml.allowedDomains).toEqual(['example.edu'])
      expect(redacted.authConfig.saml.client_secret).toBe('[REDACTED]')
      expect(redacted.authConfig.tokens[0].token).toBe('[REDACTED]')
      expect(redacted.authConfig.tokens[1].token).toBe('[REDACTED]')
    })

    it('redacts raw PEM private key strings', () => {
      const rawPem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----'
      const redacted = redactSensitiveData(rawPem)
      expect(redacted).toBe('[REDACTED]')
    })

    it('redacts raw SAML response XML documents', () => {
      const samlXml = '<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"><saml:Assertion>secret</saml:Assertion></samlp:Response>'
      const redacted = redactSensitiveData(samlXml)
      expect(redacted).toBe('[REDACTED]')
    })
  })

  describe('sanitizeAuditDetails (Size & Integrity Bounds)', () => {
    it('returns empty object when details is undefined or null', () => {
      expect(sanitizeAuditDetails(undefined)).toEqual({})
    })

    it('bounds oversized details payloads exceeding 32KB', () => {
      const hugeObject: Record<string, unknown> = {}
      for (let i = 0; i < 2000; i++) {
        hugeObject[`key_${i}`] = 'Large random payload chunk padding data 1234567890'
      }

      const sanitized = sanitizeAuditDetails(hugeObject)
      expect(sanitized._truncated).toBe(true)
      expect(sanitized._warning).toContain('32KB limit')
    })
  })
})
