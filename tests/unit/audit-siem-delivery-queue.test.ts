/**
 * Asynchronous SIEM Delivery Queue & Outbox Dispatcher Tests
 * Milestone 5 Slice 5.4 - Enterprise Audit Logging & SIEM Export
 */

import { describe, it, expect, vi } from 'vitest'
import {
  computeHmacSignature,
  formatSiemPayload,
  deliverEventToDestination,
  MAX_DELIVERY_ATTEMPTS,
} from '@/lib/audit/siem-dispatcher'
import type { SiemDestinationRecord, EnterpriseAuditEvent } from '@/lib/audit/types'

describe('SIEM Asynchronous Outbox & Dispatcher Engine', () => {
  const mockEvent: EnterpriseAuditEvent = {
    id: 'evt-1111-2222',
    schemaVersion: 1,
    tenantId: 'tenant-1234',
    category: 'security',
    action: 'role.assigned',
    actorId: 'usr-admin-1',
    actorEmail: 'admin@college.edu',
    actorType: 'admin',
    resourceType: 'tenant_user',
    resourceId: 'usr-target-2',
    outcome: 'success',
    reason: 'Granted instructor privileges',
    correlationId: 'corr-xyz-987',
    traceId: null,
    sourceComponent: 'institution_service',
    details: { assignedRole: 'instructor' },
    ipAddress: '198.51.100.5',
    userAgent: 'Mozilla/5.0',
    integrityHash: 'a'.repeat(64),
    previousHash: '0'.repeat(64),
    sequenceNumber: 42,
    classification: 'confidential',
    createdAt: '2026-11-21T10:30:00.000Z',
  }

  const mockDestination: SiemDestinationRecord = {
    id: 'dest-9999',
    tenantId: 'tenant-1234',
    name: 'College Splunk SIEM',
    destinationType: 'splunk_hec',
    endpointUrl: 'https://siem.college.edu:8088/services/collector',
    authType: 'bearer_token',
    selectedCategories: ['security', 'auth'],
    status: 'active',
    failureCount: 0,
    lastDeliveryAt: null,
    lastError: null,
    signingSecret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    createdAt: '2026-11-21T09:00:00.000Z',
    updatedAt: '2026-11-21T09:00:00.000Z',
  }

  describe('computeHmacSignature', () => {
    it('computes deterministic HMAC-SHA256 signature', () => {
      const payload = '{"test":"payload"}'
      const secret = 'secret-key-123'
      const sig1 = computeHmacSignature(payload, secret)
      const sig2 = computeHmacSignature(payload, secret)

      expect(sig1).toBe(sig2)
      expect(sig1).toMatch(/^[a-f0-9]{64}$/)
    })

    it('changes signature when payload or secret changes', () => {
      const sig1 = computeHmacSignature('{"a":1}', 'secret-1')
      const sig2 = computeHmacSignature('{"a":2}', 'secret-1')
      const sig3 = computeHmacSignature('{"a":1}', 'secret-2')

      expect(sig1).not.toBe(sig2)
      expect(sig1).not.toBe(sig3)
    })
  })

  describe('formatSiemPayload', () => {
    it('formats CloudEvents v1.0 standard envelope for webhooks', () => {
      const webhookDest = {
        ...mockDestination,
        destinationType: 'https_webhook' as const,
      }
      const raw = formatSiemPayload(webhookDest, mockEvent)
      const parsed = JSON.parse(raw)

      expect(parsed.specversion).toBe('1.0')
      expect(parsed.type).toBe('makt.audit.security.role.assigned')
      expect(parsed.id).toBe(mockEvent.id)
      expect(parsed.data.integrityHash).toBe(mockEvent.integrityHash)
    })

    it('formats Splunk HEC JSON envelope for splunk_hec destinations', () => {
      const raw = formatSiemPayload(mockDestination, mockEvent)
      const parsed = JSON.parse(raw)

      expect(parsed.sourcetype).toBe('_json')
      expect(parsed.source).toBe('makt-audit-stream')
      expect(parsed.event.action).toBe('role.assigned')
      expect(parsed.event.tenantId).toBe(mockEvent.tenantId)
    })
  })

  describe('deliverEventToDestination', () => {
    it('successfully delivers payload and includes HMAC and tracking headers', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
      })

      const result = await deliverEventToDestination(
        mockDestination,
        mockEvent,
        1,
        mockFetch as unknown as typeof fetch
      )

      expect(result.ok).toBe(true)
      expect(result.statusCode).toBe(200)
      expect(mockFetch).toHaveBeenCalledTimes(1)

      const [url, options] = mockFetch.mock.calls[0]
      expect(url).toBe(mockDestination.endpointUrl)
      expect(options.method).toBe('POST')
      expect(options.headers['X-Makt-Tenant-Id']).toBe(mockEvent.tenantId)
      expect(options.headers['X-Makt-Event-Id']).toBe(mockEvent.id)
      expect(options.headers['X-Makt-Delivery-Attempt']).toBe('1')
      expect(options.headers['X-Makt-Signature-256']).toMatch(/^[a-f0-9]{64}$/)
    })

    it('blocks outbound delivery if destination URL triggers SSRF protection', async () => {
      const ssrfDestination: SiemDestinationRecord = {
        ...mockDestination,
        endpointUrl: 'https://169.254.169.254/metadata',
      }

      const mockFetch = vi.fn()
      const result = await deliverEventToDestination(
        ssrfDestination,
        mockEvent,
        1,
        mockFetch as unknown as typeof fetch
      )

      expect(result.ok).toBe(false)
      expect(result.retryable).toBe(false)
      expect(result.error).toContain('Outbound SSRF blocked')
      expect(mockFetch).not.toHaveBeenCalled()
    })

    it('flags HTTP 500 server errors and 429 rate limits as retryable', async () => {
      const mock500Fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      })

      const res503 = await deliverEventToDestination(
        mockDestination,
        mockEvent,
        1,
        mock500Fetch as unknown as typeof fetch
      )
      expect(res503.ok).toBe(false)
      expect(res503.retryable).toBe(true)

      const mock429Fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
      })
      const res429 = await deliverEventToDestination(
        mockDestination,
        mockEvent,
        1,
        mock429Fetch as unknown as typeof fetch
      )
      expect(res429.ok).toBe(false)
      expect(res429.retryable).toBe(true)
    })

    it('flags client errors 400 Bad Request as non-retryable', async () => {
      const mock400Fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
      })

      const res400 = await deliverEventToDestination(
        mockDestination,
        mockEvent,
        1,
        mock400Fetch as unknown as typeof fetch
      )
      expect(res400.ok).toBe(false)
      expect(res400.retryable).toBe(false)
    })
  })

  describe('Constants & Thresholds', () => {
    it('sets MAX_DELIVERY_ATTEMPTS to 5 for dead letter transition', () => {
      expect(MAX_DELIVERY_ATTEMPTS).toBe(5)
    })
  })
})
