import { describe, it, expect } from 'vitest'
import {
  validateIssuer,
  validateMetadataUrl,
  validateEmailDomains,
  FORBIDDEN_PUBLIC_DOMAINS,
} from '@/lib/sso/saml-validator'
import { getSpMetadata } from '@/lib/sso/sso-service'

describe('SAML 2.0 & Identity Provider Security Validation (Milestone 5 Slice 5.3)', () => {
  describe('Issuer (EntityID) Validation', () => {
    it('accepts valid HTTPS EntityID URIs', () => {
      const valid = 'https://sts.windows.net/3b88b201-9252-4752-9b24-94c65349e5d4/'
      const res = validateIssuer(valid)
      expect(res.ok).toBe(true)
      expect(res.issuer).toBe(valid)
    })

    it('accepts valid URN EntityID format (e.g. Shibboleth / Ping)', () => {
      const valid = 'urn:mace:incommon:washington.edu'
      const res = validateIssuer(valid)
      expect(res.ok).toBe(true)
      expect(res.issuer).toBe(valid)
    })

    it('rejects empty or whitespace-only issuer', () => {
      expect(validateIssuer('').ok).toBe(false)
      expect(validateIssuer('   ').ok).toBe(false)
      expect(validateIssuer(null).ok).toBe(false)
    })

    it('rejects invalid non-URI strings', () => {
      const res = validateIssuer('ftp://invalid-protocol.com')
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Issuer must be a valid URI')
    })
  })

  describe('Metadata URL Protection', () => {
    it('accepts valid HTTPS metadata URLs', () => {
      const res = validateMetadataUrl('https://login.microsoftonline.com/common/federationmetadata/2007-06/federationmetadata.xml')
      expect(res.ok).toBe(true)
    })

    it('allows undefined / empty metadata URL (for manual/offline XML configuration)', () => {
      expect(validateMetadataUrl(undefined).ok).toBe(true)
      expect(validateMetadataUrl('').ok).toBe(true)
    })

    it('rejects unencrypted HTTP metadata URLs to prevent MITM tampering', () => {
      const res = validateMetadataUrl('http://insecure-idp.school.edu/metadata.xml')
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Metadata URL must use HTTPS')
    })

    it('rejects malformed URLs', () => {
      const res = validateMetadataUrl('not-a-url')
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Invalid Metadata URL format')
    })
  })

  describe('Institutional Email Domain Sanitization & Namespace Defense', () => {
    it('accepts valid institutional domains', () => {
      const domains = ['harvard.edu', 'college.harvard.edu', 'mit.edu']
      const res = validateEmailDomains(domains)
      expect(res.ok).toBe(true)
      expect(res.sanitizedDomains).toEqual(['harvard.edu', 'college.harvard.edu', 'mit.edu'])
    })

    it('normalizes uppercase letters and removes surrounding whitespace', () => {
      const domains = ['  OXFORD.AC.UK  ', 'Stanford.EDU']
      const res = validateEmailDomains(domains)
      expect(res.ok).toBe(true)
      expect(res.sanitizedDomains).toEqual(['oxford.ac.uk', 'stanford.edu'])
    })

    it('strictly forbids public free-mail domains (e.g. gmail, yahoo, hotmail)', () => {
      for (const forbidden of FORBIDDEN_PUBLIC_DOMAINS) {
        const res = validateEmailDomains([forbidden])
        expect(res.ok).toBe(false)
        expect(res.error).toContain('Public email domain')
      }
    })

    it('strictly forbids platform domains (e.g. preciopana.com, lmsplatform.com, localhost)', () => {
      expect(validateEmailDomains(['preciopana.com']).ok).toBe(false)
      expect(validateEmailDomains(['sub.preciopana.com']).ok).toBe(false)
      expect(validateEmailDomains(['localhost']).ok).toBe(false)
    })

    it('rejects invalid or malformed domain syntax', () => {
      expect(validateEmailDomains(['not_a_domain']).ok).toBe(false)
      expect(validateEmailDomains(['-leading-hyphen.edu']).ok).toBe(false)
      expect(validateEmailDomains([]).ok).toBe(false)
    })
  })

  describe('Service Provider (SP) Metadata Configuration', () => {
    it('generates valid SP EntityID and ACS URL aligned with Supabase SAML specs', () => {
      const sp = getSpMetadata()
      expect(sp.entityId).toContain('/auth/v1/sso/saml/metadata')
      expect(sp.acsUrl).toContain('/auth/v1/sso/saml/acs')
      expect(sp.nameIdFormat).toBe('urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress')
      expect(sp.requiredAttributes.length).toBeGreaterThan(0)
    })
  })
})
