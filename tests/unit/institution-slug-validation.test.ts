import { describe, it, expect } from 'vitest'
import {
  RESERVED_SLUGS,
  validateSchoolSlug,
  SLUG_MIN_LENGTH,
  SLUG_MAX_LENGTH,
  SLUG_TAKEN_MESSAGE,
} from '@/lib/tenant/school-slug'

describe('Institution Slug Validation (Milestone 5 Slice 5.1)', () => {
  describe('Valid Slugs', () => {
    it('accepts standard institutional slugs', () => {
      const valid = ['mit', 'stanford-online', 'harvard-ext-2026', 'oxford-academy', 'acme-school']
      for (const slug of valid) {
        const res = validateSchoolSlug(slug)
        expect(res.ok).toBe(true)
        if (res.ok) {
          expect(res.slug).toBe(slug)
        }
      }
    })

    it('normalizes uppercase and trims whitespace', () => {
      expect(validateSchoolSlug('  MIT-Online  ')).toEqual({ ok: true, slug: 'mit-online' })
      expect(validateSchoolSlug('STANFORD')).toEqual({ ok: true, slug: 'stanford' })
    })

    it('enforces length boundaries: 3 to 63 characters', () => {
      expect(validateSchoolSlug('a1b').ok).toBe(true)
      expect(validateSchoolSlug('a'.repeat(SLUG_MIN_LENGTH)).ok).toBe(true)
      expect(validateSchoolSlug('a'.repeat(SLUG_MAX_LENGTH)).ok).toBe(true)
      expect(validateSchoolSlug('a'.repeat(SLUG_MIN_LENGTH - 1)).ok).toBe(false)
      expect(validateSchoolSlug('a'.repeat(SLUG_MAX_LENGTH + 1)).ok).toBe(false)
    })
  })

  describe('Reserved Platform Slugs & Collisions', () => {
    it('rejects core platform infrastructure slugs', () => {
      const coreReserved = [
        'app',
        'api',
        'admin',
        'platform',
        'auth',
        'localhost',
        'www',
        'static',
        'cdn',
      ]
      for (const slug of coreReserved) {
        const res = validateSchoolSlug(slug)
        expect(res.ok).toBe(false)
        if (!res.ok) {
          expect(res.error).toBe('This slug is reserved')
        }
      }
    })

    it('rejects Milestone 4 and Milestone 5 protected namespaces', () => {
      const m4m5Reserved = [
        'marketplace',
        'billing',
        'root',
        'portal',
        'internal',
        'sysadmin',
        'oauth',
        'webhook',
        'webhooks',
        'security',
        'checkout',
        'terms',
        'privacy',
      ]
      for (const slug of m4m5Reserved) {
        expect(RESERVED_SLUGS).toContain(slug)
        const res = validateSchoolSlug(slug)
        expect(res.ok).toBe(false)
        if (!res.ok) {
          expect(res.error).toBe('This slug is reserved')
        }
      }
    })

    it('rejects case-insensitive variants of reserved slugs', () => {
      expect(validateSchoolSlug('MARKETPLACE').ok).toBe(false)
      expect(validateSchoolSlug('  Billing  ').ok).toBe(false)
      expect(validateSchoolSlug('Portal').ok).toBe(false)
    })
  })

  describe('Invalid Character Shapes & Injection Attacks', () => {
    it('rejects leading, trailing, and consecutive dashes', () => {
      const badDashes = ['-mit', 'mit-', 'mit--online', '---']
      for (const b of badDashes) {
        expect(validateSchoolSlug(b).ok).toBe(false)
      }
    })

    it('rejects spaces, special characters, and path traversals', () => {
      const badChars = [
        'mit online',
        'mit_online',
        'mit.online',
        'mit/online',
        '../admin',
        '<script>',
        'mit@school',
        'mit!online',
        'acmé',
      ]
      for (const b of badChars) {
        expect(validateSchoolSlug(b).ok).toBe(false)
      }
    })

    it('rejects empty, null, and non-string inputs safely', () => {
      expect(validateSchoolSlug('').ok).toBe(false)
      expect(validateSchoolSlug('   ').ok).toBe(false)
      expect(validateSchoolSlug(null).ok).toBe(false)
      expect(validateSchoolSlug(undefined).ok).toBe(false)
      expect(validateSchoolSlug(12345).ok).toBe(false)
      expect(validateSchoolSlug({}).ok).toBe(false)
    })

    it('defines standard duplicate message', () => {
      expect(SLUG_TAKEN_MESSAGE).toBe('This school URL is already taken')
    })
  })
})
