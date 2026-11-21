import { describe, it, expect } from 'vitest'
import {
  isValidHexColor,
  isSafeAssetUrl,
  sanitizeFontFamily,
  sanitizeText,
  ALLOWED_FONT_FAMILIES,
} from '@/lib/institution/branding-sanitizer'

describe('Institution Branding Sanitization & Security (Milestone 5 Slice 5.1)', () => {
  describe('Hex Color Validation & CSS Injection Prevention', () => {
    it('accepts valid 6-digit hex color codes', () => {
      const validColors = ['#2563eb', '#7c3aed', '#ffffff', '#000000', '#F43F5E', '#10B981']
      for (const hex of validColors) {
        expect(isValidHexColor(hex)).toBe(true)
      }
    })

    it('rejects shorthand 3-digit hex codes to enforce uniform CSS token contracts', () => {
      expect(isValidHexColor('#fff')).toBe(false)
      expect(isValidHexColor('#000')).toBe(false)
    })

    it('rejects hex codes without hash, with bad chars, or malicious CSS injection', () => {
      const badHexes = [
        '2563eb',
        '#2563e',
        '#2563ebb',
        '#ghijkl',
        'rgb(0,0,0)',
        'blue',
        '#2563eb; background: red;',
        '#2563eb</style><script>alert(1)</script>',
        'url(javascript:alert(1))',
        'expression(alert(1))',
      ]
      for (const bad of badHexes) {
        expect(isValidHexColor(bad)).toBe(false)
      }
    })

    it('handles non-string and empty inputs safely', () => {
      expect(isValidHexColor(null)).toBe(false)
      expect(isValidHexColor(undefined)).toBe(false)
      expect(isValidHexColor('')).toBe(false)
      expect(isValidHexColor(123456)).toBe(false)
    })
  })

  describe('Asset URL Safety & XSS Defense', () => {
    it('accepts secure https and http asset URLs', () => {
      const validUrls = [
        'https://cdn.example.com/logos/mit.png',
        'https://subdomain.school.edu/assets/crest.svg',
        'http://localhost:3000/logo.png',
      ]
      for (const url of validUrls) {
        expect(isSafeAssetUrl(url)).toBe(true)
      }
    })

    it('strictly forbids javascript:, data:, and local file URLs', () => {
      const maliciousUrls = [
        'javascript:alert(1)',
        'JAVASCRIPT:alert(document.cookie)',
        'javascript://cdn.com/logo.png%0Aalert(1)',
        'data:text/html,<script>alert(1)</script>',
        'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxzY3JpcHQ+YWxlcnQoMSk8L3NjcmlwdD48L3N2Zz4=',
        'file:///etc/passwd',
        'vbscript:msgbox("pwnd")',
        '//relative-scheme.com/logo.png',
      ]
      for (const bad of maliciousUrls) {
        expect(isSafeAssetUrl(bad)).toBe(false)
      }
    })

    it('rejects empty and malformed URLs', () => {
      expect(isSafeAssetUrl('')).toBe(false)
      expect(isSafeAssetUrl('not a url')).toBe(false)
      expect(isSafeAssetUrl(null)).toBe(false)
    })
  })

  describe('Typography Font Family Whitelist', () => {
    it('accepts approved font families and preserves casing', () => {
      for (const font of ALLOWED_FONT_FAMILIES) {
        expect(sanitizeFontFamily(font)).toBe(font)
      }
    })

    it('normalizes case differences against whitelist', () => {
      expect(sanitizeFontFamily('inter')).toBe('Inter')
      expect(sanitizeFontFamily('ROBOTO')).toBe('Roboto')
      expect(sanitizeFontFamily('open sans')).toBe('Open Sans')
    })

    it('falls back to "Inter" for unapproved or injected font names', () => {
      const disallowed = [
        'Comic Sans MS',
        'Papyrus; alert(1);',
        'Helvetica, sans-serif; --danger: evil',
        '<script>alert(1)</script>',
        '',
        null,
      ]
      for (const font of disallowed) {
        expect(sanitizeFontFamily(font)).toBe('Inter')
      }
    })
  })

  describe('HTML Text Sanitization', () => {
    it('strips all HTML tags and preserves plain text', () => {
      expect(sanitizeText('<b>Acme</b> Academy')).toBe('Acme Academy')
      expect(sanitizeText('<script>alert("xss")</script>MIT Online')).toBe('alert("xss")MIT Online')
      expect(sanitizeText('<a href="https://evil.com">Click me</a>')).toBe('Click me')
    })

    it('trims whitespace and enforces maximum length', () => {
      expect(sanitizeText('  Stanford  ')).toBe('Stanford')
      expect(sanitizeText('a'.repeat(600), 500)).toHaveLength(500)
    })
  })
})
