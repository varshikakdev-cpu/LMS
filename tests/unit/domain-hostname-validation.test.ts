import { describe, it, expect } from 'vitest'
import {
  normalizeHostname,
  PUBLIC_SUFFIXES,
  RESERVED_PLATFORM_HOSTS,
} from '@/lib/domains/hostname-validator'

describe('Domain Hostname Normalization & Security Validation (Milestone 5 Slice 5.2)', () => {
  describe('Valid Hostnames & Normalization', () => {
    it('accepts and preserves valid canonical hostnames', () => {
      const valid = [
        'portal.mit.edu',
        'academy.stanford.org',
        'learning.acme-corp.com',
        'courses.institute.co.uk',
        'sub.domain.example.com',
      ]
      for (const h of valid) {
        const res = normalizeHostname(h)
        expect(res.ok).toBe(true)
        if (res.ok) {
          expect(res.hostname).toBe(h)
        }
      }
    })

    it('normalizes uppercase, trailing dots, and whitespace', () => {
      expect(normalizeHostname('  PORTAL.MIT.EDU.  ')).toEqual({
        ok: true,
        hostname: 'portal.mit.edu',
      })
      expect(normalizeHostname('Academy.Stanford.Edu.')).toEqual({
        ok: true,
        hostname: 'academy.stanford.edu',
      })
    })

    it('strips protocols, paths, query strings, and ports', () => {
      expect(normalizeHostname('https://portal.academy.edu/')).toEqual({
        ok: true,
        hostname: 'portal.academy.edu',
      })
      expect(normalizeHostname('http://portal.academy.edu:3000/dashboard?tab=1')).toEqual({
        ok: true,
        hostname: 'portal.academy.edu',
      })
    })

    it('enforces length boundaries: 4 to 253 characters overall', () => {
      expect(normalizeHostname('a.co').ok).toBe(true)
      expect(normalizeHostname('abc').ok).toBe(false)
      expect(normalizeHostname(`${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.com`).ok).toBe(true)
      expect(normalizeHostname(`${'a'.repeat(250)}.com`).ok).toBe(false)
    })
  })

  describe('RFC 1123 Label Shape Validation', () => {
    it('rejects leading or trailing hyphens in domain labels', () => {
      expect(normalizeHostname('-portal.academy.edu').ok).toBe(false)
      expect(normalizeHostname('portal-.academy.edu').ok).toBe(false)
      expect(normalizeHostname('portal.-academy.edu').ok).toBe(false)
    })

    it('rejects consecutive dots and empty labels', () => {
      expect(normalizeHostname('portal..academy.edu').ok).toBe(false)
      expect(normalizeHostname('.academy.edu').ok).toBe(false)
    })

    it('rejects label lengths exceeding 63 characters', () => {
      const longLabel = 'a'.repeat(64)
      const res = normalizeHostname(`${longLabel}.example.com`)
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.error).toContain('exceeds maximum length of 63 characters')
      }
    })

    it('rejects spaces, underscores, and special characters', () => {
      const bad = [
        'portal academy.com',
        'portal_academy.com',
        'portal@academy.com',
        'portal!academy.com',
        'portal#academy.com',
        '<script>alert(1)</script>.com',
      ]
      for (const b of bad) {
        expect(normalizeHostname(b).ok).toBe(false)
      }
    })
  })

  describe('Security Boundaries & Namespace Defense', () => {
    it('strictly forbids wildcard domains', () => {
      expect(normalizeHostname('*.academy.edu').ok).toBe(false)
      expect(normalizeHostname('*.example.com').ok).toBe(false)
    })

    it('rejects IP literals (IPv4 and IPv6)', () => {
      const ips = [
        '192.168.1.1',
        '10.0.0.1',
        '127.0.0.1',
        '::1',
        '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      ]
      for (const ip of ips) {
        const res = normalizeHostname(ip)
        expect(res.ok).toBe(false)
        if (!res.ok) {
          expect(res.error).toContain('IP address literals cannot be registered')
        }
      }
    })

    it('rejects platform hosts and platform subdomains', () => {
      for (const host of RESERVED_PLATFORM_HOSTS) {
        expect(normalizeHostname(host).ok).toBe(false)
      }
      expect(normalizeHostname('mit.lmsplatform.com').ok).toBe(false)
      expect(normalizeHostname('acme.preciopana.com').ok).toBe(false)
      expect(normalizeHostname('sub.lvh.me').ok).toBe(false)
      expect(normalizeHostname('sub.localhost').ok).toBe(false)
    })

    it('rejects TLD-only or public suffix registrations', () => {
      for (const suffix of ['com', 'org', 'net', 'edu', 'vercel.app', 'github.io']) {
        expect(PUBLIC_SUFFIXES).toContain(suffix)
        expect(normalizeHostname(suffix).ok).toBe(false)
      }
    })

    it('rejects single-label hostnames without dot', () => {
      expect(normalizeHostname('localhost').ok).toBe(false)
      expect(normalizeHostname('academy').ok).toBe(false)
    })
  })
})
