/**
 * SSRF & Destination Validation Tests for SIEM Export
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging
 */

import { describe, it, expect } from 'vitest'
import {
  validateSiemEndpoint,
  validateSiemEndpointDns,
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
} from '@/lib/audit/ssrf-validator'

describe('SIEM Endpoint SSRF & Network Validation Engine', () => {
  describe('Private IPv4 Address Defense', () => {
    it('detects RFC 1918 private IPv4 ranges', () => {
      // 10.0.0.0/8
      expect(isPrivateOrReservedIpv4('10.0.0.1')).toBe(true)
      expect(isPrivateOrReservedIpv4('10.254.12.3')).toBe(true)

      // 172.16.0.0/12
      expect(isPrivateOrReservedIpv4('172.16.0.1')).toBe(true)
      expect(isPrivateOrReservedIpv4('172.31.255.255')).toBe(true)
      expect(isPrivateOrReservedIpv4('172.32.0.1')).toBe(false) // Public

      // 192.168.0.0/16
      expect(isPrivateOrReservedIpv4('192.168.1.1')).toBe(true)
      expect(isPrivateOrReservedIpv4('192.168.100.254')).toBe(true)
    })

    it('detects loopback and carrier NAT addresses', () => {
      // 127.0.0.0/8
      expect(isPrivateOrReservedIpv4('127.0.0.1')).toBe(true)
      expect(isPrivateOrReservedIpv4('127.1.2.3')).toBe(true)

      // 100.64.0.0/10
      expect(isPrivateOrReservedIpv4('100.64.0.1')).toBe(true)
      expect(isPrivateOrReservedIpv4('100.127.255.255')).toBe(true)
    })

    it('detects cloud metadata link-local address 169.254.169.254', () => {
      expect(isPrivateOrReservedIpv4('169.254.169.254')).toBe(true)
      expect(isPrivateOrReservedIpv4('169.254.1.1')).toBe(true)
    })

    it('identifies public IPv4 addresses correctly', () => {
      expect(isPrivateOrReservedIpv4('8.8.8.8')).toBe(false)
      expect(isPrivateOrReservedIpv4('1.1.1.1')).toBe(false)
      expect(isPrivateOrReservedIpv4('104.21.48.1')).toBe(false)
    })
  })

  describe('Private IPv6 Address Defense', () => {
    it('detects IPv6 loopback and unique local addresses', () => {
      expect(isPrivateOrReservedIpv6('::1')).toBe(true)
      expect(isPrivateOrReservedIpv6('::')).toBe(true)
      expect(isPrivateOrReservedIpv6('fc00::1')).toBe(true)
      expect(isPrivateOrReservedIpv6('fd12:3456:789a::1')).toBe(true)
      expect(isPrivateOrReservedIpv6('fe80::1')).toBe(true)
    })

    it('detects IPv4-mapped IPv6 pointing to private addresses', () => {
      expect(isPrivateOrReservedIpv6('::ffff:127.0.0.1')).toBe(true)
      expect(isPrivateOrReservedIpv6('::ffff:169.254.169.254')).toBe(true)
      expect(isPrivateOrReservedIpv6('::ffff:10.0.0.1')).toBe(true)
    })
  })

  describe('validateSiemEndpoint', () => {
    it('approves legitimate public HTTPS endpoints', () => {
      const validUrls = [
        'https://siem.enterprise.org/events',
        'https://hec.splunk.company.com:8088/services/collector',
        'https://otel-collector.corp.net:4318/v1/logs',
        'https://elastic.institution.ac.uk:9200/_bulk',
      ]

      for (const url of validUrls) {
        const res = validateSiemEndpoint(url)
        expect(res.valid).toBe(true)
      }
    })

    it('rejects unencrypted HTTP in production mode', () => {
      const res = validateSiemEndpoint('http://siem.public.com/webhook', {
        allowLocalhostInTest: false,
      })
      expect(res.valid).toBe(false)
      expect(res.reason).toContain('HTTPS is required')
    })

    it('rejects dangerous protocols (file, ftp, gopher, javascript)', () => {
      const dangerous = [
        'file:///etc/passwd',
        'ftp://siem.net/logs',
        'gopher://siem.net:70',
        'javascript:alert(1)',
      ]

      for (const url of dangerous) {
        const res = validateSiemEndpoint(url)
        expect(res.valid).toBe(false)
      }
    })

    it('rejects cloud metadata hostnames', () => {
      const blockedHosts = [
        'https://169.254.169.254/latest/meta-data',
        'https://metadata.google.internal/computeMetadata/v1/',
        'https://instance-data/latest/meta-data',
      ]

      for (const url of blockedHosts) {
        const res = validateSiemEndpoint(url)
        expect(res.valid).toBe(false)
        expect(res.reason).toContain('restricted cloud metadata')
      }
    })

    it('rejects RFC 1918 private IP destinations in HTTPS URLs', () => {
      const privateUrls = [
        'https://10.0.0.5/collector',
        'https://172.20.10.2:8443/logs',
        'https://192.168.1.50:443/webhook',
      ]

      for (const url of privateUrls) {
        const res = validateSiemEndpoint(url)
        expect(res.valid).toBe(false)
        expect(res.reason).toContain('private, link-local, or reserved network')
      }
    })

    it('rejects dangerous ports (SSH 22, SMTP 25, DB 5432, Redis 6379)', () => {
      const dangerousPorts = [
        'https://siem.enterprise.org:22/collector',
        'https://siem.enterprise.org:25/collector',
        'https://siem.enterprise.org:5432/collector',
        'https://siem.enterprise.org:6379/collector',
      ]

      for (const url of dangerousPorts) {
        const res = validateSiemEndpoint(url)
        expect(res.valid).toBe(false)
        expect(res.reason).toContain('Target port')
      }
    })
  })

  describe('validateSiemEndpointDns (DNS Rebinding Defense)', () => {
    it('approves endpoints that resolve to public IPs', async () => {
      const res = await validateSiemEndpointDns('https://1.1.1.1/events')
      expect(res.valid).toBe(true)
    })

    it('rejects endpoints resolving to private IP ranges', async () => {
      const res = await validateSiemEndpointDns('https://10.254.1.1/events')
      expect(res.valid).toBe(false)
      expect(res.reason).toContain('private, link-local, or reserved network')
    })

    it('rejects localhost in non-test mode', async () => {
      const res = await validateSiemEndpointDns('https://localhost/events', { allowLocalhostInTest: false })
      expect(res.valid).toBe(false)
      expect(res.reason).toContain('Loopback address localhost is strictly forbidden in production')
    })
  })
})
