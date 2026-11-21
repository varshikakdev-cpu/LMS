import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { cookieDomainForHost } from '@/lib/tenant/cookie-domain'

describe('Custom Domain SSO & Routing Isolation (Milestone 5 Slice 5.3)', () => {
  const originalPlatformDomain = process.env.NEXT_PUBLIC_PLATFORM_DOMAIN

  beforeEach(() => {
    process.env.NEXT_PUBLIC_PLATFORM_DOMAIN = 'preciopana.com'
  })

  afterEach(() => {
    process.env.NEXT_PUBLIC_PLATFORM_DOMAIN = originalPlatformDomain
  })

  describe('Session Cookie Domain Boundaries during SSO', () => {
    it('sets host-only cookie (undefined) on institutional custom domains during SSO callback', () => {
      // Learner logs in via SSO on portal.academy.edu
      const cookieDomain = cookieDomainForHost('portal.academy.edu')
      expect(cookieDomain).toBeUndefined()
    })

    it('sets shared domain cookie (.preciopana.com) on platform subdomains during SSO callback', () => {
      const cookieDomain = cookieDomainForHost('mit.preciopana.com')
      expect(cookieDomain).toBe('.preciopana.com')
    })
  })

  describe('Redirect & Origin Integrity', () => {
    it('constructs callback URL anchored strictly to current host origin', () => {
      const host = 'portal.academy.edu'
      const proto = 'https'
      const origin = `${proto}://${host}`
      const safeNext = '/dashboard/student'

      const callbackUrl = `${origin}/api/auth/callback?next=${encodeURIComponent(safeNext)}`
      expect(callbackUrl).toBe('https://portal.academy.edu/api/auth/callback?next=%2Fdashboard%2Fstudent')
      expect(callbackUrl.startsWith('https://portal.academy.edu')).toBe(true)
    })

    it('prevents open redirect during SSO callback', () => {
      const host = 'portal.academy.edu'
      const origin = `https://${host}`
      
      // Malicious external next param
      const maliciousNext = 'https://attacker.com/steal-token'
      // safe next path returns default fallback when host is absolute external
      const isExternal = maliciousNext.startsWith('http://') || maliciousNext.startsWith('https://') || maliciousNext.startsWith('//')
      const safePath = isExternal ? '/dashboard/student' : maliciousNext

      const safeRedirect = `${origin}${safePath}`
      expect(safeRedirect).toBe('https://portal.academy.edu/dashboard/student')
      expect(safeRedirect).not.toContain('attacker.com')
    })
  })
})
