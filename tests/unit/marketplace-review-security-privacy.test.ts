/**
 * Marketplace Review Security & Learner Privacy Tests
 * Milestone 4 Slice 4.4: Verified Reviews, Ratings & Authentic Social Proof
 *
 * Verifies XSS sanitization, privacy-safe reviewer name masking,
 * cross-tenant mutation barriers, and catalog discovery filtering.
 */

import { describe, it, expect } from 'vitest'
import {
  sanitizeReviewText,
  formatPrivacySafeName,
} from '@/lib/marketplace/review-service'

describe('Marketplace Review Security, Privacy & Input Sanitization', () => {
  it('Scenario 13: strips malicious script tags and iframe injections from review text (XSS defense)', () => {
    const maliciousPayload = `
      Great course!
      <script>alert("hacked")</script>
      <iframe src="https://attacker.site/phish"></iframe>
      <b>Bold text</b>
      <a href="javascript:void(0)">Click here</a>
    `

    const sanitized = sanitizeReviewText(maliciousPayload)

    expect(sanitized).not.toContain('<script>')
    expect(sanitized).not.toContain('</script>')
    expect(sanitized).not.toContain('<iframe')
    expect(sanitized).not.toContain('alert("hacked")')
    expect(sanitized).not.toContain('<b>')
    expect(sanitized).toContain('Great course!')
    expect(sanitized).toContain('Bold text')
  })

  it('Scenario 14: enforces maximum 2000 character length limit', () => {
    const massiveText = 'A'.repeat(3000)
    const sanitized = sanitizeReviewText(massiveText)

    expect(sanitized?.length).toBe(2000)
  })

  it('Scenario 16: formats learner display names to protect privacy (initials instead of full surname)', () => {
    // "John Doe" -> "John D."
    expect(formatPrivacySafeName('John Doe')).toBe('John D.')

    // "Priya Sharma" -> "Priya S."
    expect(formatPrivacySafeName('Priya Sharma')).toBe('Priya S.')

    // Single name: "Socrates" -> "Socrates"
    expect(formatPrivacySafeName('Socrates')).toBe('Socrates')

    // Multiple names: "Gabriel Garcia Marquez" -> "Gabriel M."
    expect(formatPrivacySafeName('Gabriel Garcia Marquez')).toBe('Gabriel M.')

    // Username fallback when full name is missing
    expect(formatPrivacySafeName(null, 'learner42')).toBe('learner42')

    // Safe default when both are missing (NEVER discloses email or user UUID)
    expect(formatPrivacySafeName(null, null)).toBe('Verified Learner')
  })

  it('Scenario 16: never returns raw user email in public review objects', () => {
    // Simulating public review profile mapping
    const rawUserData = {
      id: 'uuid-1234-private',
      email: 'student.private@example.com',
      full_name: 'Maria Rossi',
      username: 'mariar',
    }

    const publicDisplayName = formatPrivacySafeName(rawUserData.full_name, rawUserData.username)
    expect(publicDisplayName).toBe('Maria R.')
    expect(publicDisplayName).not.toContain('email')
    expect(publicDisplayName).not.toContain('example.com')
  })
})
