/**
 * Unit Tests for SIEM Guarded Transport & SSRF Defense Engine
 * Milestone 5 Slice 2 (M5-S2) - Staging Hardening & SSRF Defense (FIND-M5-07)
 */

import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import http from 'http'
import https from 'https'
import tls from 'tls'
import fs from 'fs'
import { execSync } from 'child_process'
import {
  guardedFetch,
  resolveAndValidateDestinationIp,
  SiemSsrfError,
  DEFAULT_SIEM_TIMEOUT_MS,
  MAX_SIEM_RESPONSE_BYTES,
} from '@/lib/audit/guarded-fetch'

describe('SIEM Guarded Transport Engine (FIND-M5-07)', () => {
  let mockServer: http.Server
  let mockServerPort: number

  let mockHttpsServer: https.Server
  let mockHttpsServerPort: number
  let testTlsCert: string
  let testTlsKey: string
  let lastServernameSeen = ''
  let lastRemoteAddressSeen = ''

  beforeAll(async () => {
    // 1. Plain HTTP mock server
    mockServer = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status: 'delivered', receivedHost: req.headers.host }))
      } else if (req.url === '/redirect') {
        res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' })
        res.end()
      } else if (req.url === '/slow') {
        // Does not respond immediately
        setTimeout(() => {
          res.writeHead(200)
          res.end('delayed')
        }, 500)
      } else if (req.url === '/huge') {
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        // Send chunks exceeding test byte limit
        const chunk = 'A'.repeat(1024)
        for (let i = 0; i < 20; i++) {
          res.write(chunk)
        }
        res.end()
      } else {
        res.writeHead(404)
        res.end('Not Found')
      }
    })

    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => {
        const addr = mockServer.address()
        if (typeof addr === 'object' && addr !== null) {
          mockServerPort = addr.port
        }
        resolve()
      })
    })

    // 2. Mock TLS / HTTPS server for SNI, certificate validation & remoteAddress testing
    try {
      execSync(
        "openssl req -x509 -newkey rsa:2048 -nodes -sha256 -subj '/CN=siem.test.internal' -days 1 -keyout /tmp/siem-guard-key.pem -out /tmp/siem-guard-cert.pem 2>/dev/null"
      )
      testTlsCert = fs.readFileSync('/tmp/siem-guard-cert.pem', 'utf8')
      testTlsKey = fs.readFileSync('/tmp/siem-guard-key.pem', 'utf8')

      mockHttpsServer = https.createServer({ key: testTlsKey, cert: testTlsCert }, (req, res) => {
        const socket = req.socket as tls.TLSSocket
        lastServernameSeen = socket.servername || ''
        lastRemoteAddressSeen = req.socket.remoteAddress || ''
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            ok: true,
            servername: lastServernameSeen,
            remoteAddress: lastRemoteAddressSeen,
          })
        )
      })

      await new Promise<void>((resolve) => {
        mockHttpsServer.listen(0, '127.0.0.1', () => {
          const addr = mockHttpsServer.address()
          if (typeof addr === 'object' && addr !== null) {
            mockHttpsServerPort = addr.port
          }
          resolve()
        })
      })
    } catch {
      // Fallback if openssl unavailable in environment
    }
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      mockServer.close(() => resolve())
    })
    if (mockHttpsServer) {
      await new Promise<void>((resolve) => {
        mockHttpsServer.close(() => resolve())
      })
    }
    try {
      if (fs.existsSync('/tmp/siem-guard-key.pem')) fs.unlinkSync('/tmp/siem-guard-key.pem')
      if (fs.existsSync('/tmp/siem-guard-cert.pem')) fs.unlinkSync('/tmp/siem-guard-cert.pem')
    } catch {
      // Ignore cleanup error
    }
  })

  describe('DNS Resolution & SSRF IP Defense (resolveAndValidateDestinationIp)', () => {
    it('approves public IP addresses directly', async () => {
      const ip = await resolveAndValidateDestinationIp('8.8.8.8')
      expect(ip).toBe('8.8.8.8')
    })

    it('rejects RFC 1918 private IPv4 addresses', async () => {
      await expect(resolveAndValidateDestinationIp('10.0.0.1')).rejects.toThrow(
        /private, link-local, or reserved network/
      )
      await expect(resolveAndValidateDestinationIp('172.16.5.1')).rejects.toThrow(
        /private, link-local, or reserved network/
      )
      await expect(resolveAndValidateDestinationIp('192.168.1.100')).rejects.toThrow(
        /private, link-local, or reserved network/
      )
    })

    it('rejects AWS/GCP cloud metadata link-local address 169.254.169.254', async () => {
      await expect(resolveAndValidateDestinationIp('169.254.169.254')).rejects.toThrow(
        /private, link-local, or reserved network/
      )
    })

    it('rejects IPv6 private, loopback and unique local addresses', async () => {
      await expect(resolveAndValidateDestinationIp('[fc00::1]')).rejects.toThrow(
        /private or reserved network/
      )
      await expect(resolveAndValidateDestinationIp('[fe80::1]')).rejects.toThrow(
        /private or reserved network/
      )
      await expect(resolveAndValidateDestinationIp('[::ffff:10.0.0.1]')).rejects.toThrow(
        /private or reserved network/
      )
    })

    it('rejects localhost when not explicitly allowed in test', async () => {
      await expect(
        resolveAndValidateDestinationIp('localhost', { allowLocalhostInTest: false })
      ).rejects.toThrow(/Loopback address localhost is strictly forbidden in production/)
    })

    it('detects DNS rebinding when DNS lookup resolves to private IP', async () => {
      const mockLookup = async () => [
        { address: '10.0.0.50', family: 4 },
      ]

      await expect(
        resolveAndValidateDestinationIp('rebound.attacker.com', {
          lookupFn: mockLookup,
        })
      ).rejects.toThrow(/DNS rebinding prevention/)
    })
  })

  describe('guardedFetch Transport Security', () => {
    it('delivers request successfully to allowed test endpoint and preserves Host header', async () => {
      const targetUrl = `http://127.0.0.1:${mockServerPort}/ok`
      const res = await guardedFetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hello: 'world' }),
        allowLocalhostInTest: true,
      })

      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.status).toBe('delivered')
      expect(data.receivedHost).toBe(`127.0.0.1:${mockServerPort}`)
    })

    it('strictly blocks HTTP 302 redirects to prevent SSRF bypass', async () => {
      const targetUrl = `http://127.0.0.1:${mockServerPort}/redirect`
      await expect(
        guardedFetch(targetUrl, {
          allowLocalhostInTest: true,
        })
      ).rejects.toThrow(/Redirects are strictly prohibited for SIEM transport/)
    })

    it('enforces response body size limits and destroys socket when limit exceeded', async () => {
      const targetUrl = `http://127.0.0.1:${mockServerPort}/huge`
      await expect(
        guardedFetch(targetUrl, {
          allowLocalhostInTest: true,
          maxResponseBytes: 4096, // Limit to 4 KB for test
        })
      ).rejects.toThrow(/Response body exceeded maximum limit of 4096 bytes/)
    })

    it('enforces request timeout when server hangs', async () => {
      const targetUrl = `http://127.0.0.1:${mockServerPort}/slow`
      await expect(
        guardedFetch(targetUrl, {
          allowLocalhostInTest: true,
          timeoutMs: 50, // Short timeout for test
        })
      ).rejects.toThrow(/SIEM request timed out after 50ms/)
    })

    it('respects AbortSignal for early cancellation', async () => {
      const controller = new AbortController()
      const targetUrl = `http://127.0.0.1:${mockServerPort}/slow`

      const fetchPromise = guardedFetch(targetUrl, {
        allowLocalhostInTest: true,
        signal: controller.signal,
        timeoutMs: 5000,
      })

      setTimeout(() => controller.abort(), 20)

      await expect(fetchPromise).rejects.toThrow(/aborted/)
    })

    it('rejects forbidden cloud metadata and private IP URLs before network connection', async () => {
      await expect(
        guardedFetch('https://169.254.169.254/latest/meta-data')
      ).rejects.toThrow(SiemSsrfError)

      await expect(
        guardedFetch('https://10.200.1.1/events')
      ).rejects.toThrow(SiemSsrfError)
    })

    it('strictly enforces TLS certificate validation (rejects untrusted self-signed cert)', async () => {
      if (!mockHttpsServerPort) return
      const targetUrl = `https://siem.test.internal:${mockHttpsServerPort}/test`
      await expect(
        guardedFetch(targetUrl, {
          allowLocalhostInTest: true,
          lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
        })
      ).rejects.toThrow(/self-signed certificate|UNABLE_TO_VERIFY_LEAF_SIGNATURE/)
    })

    it('verifies TLS SNI servername, certificate validation, and socket.remoteAddress', async () => {
      if (!mockHttpsServerPort) return
      const targetUrl = `https://siem.test.internal:${mockHttpsServerPort}/test`
      const res = await guardedFetch(targetUrl, {
        allowLocalhostInTest: true,
        lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
        ca: testTlsCert,
      })

      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.ok).toBe(true)
      expect(lastServernameSeen).toBe('siem.test.internal')
      expect(lastRemoteAddressSeen).toBe('127.0.0.1')
    })

    it('rejects connection when certificate hostname does not match requested hostname', async () => {
      if (!mockHttpsServerPort) return
      const targetUrl = `https://wrong.test.internal:${mockHttpsServerPort}/test`
      await expect(
        guardedFetch(targetUrl, {
          allowLocalhostInTest: true,
          lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
          ca: testTlsCert,
        })
      ).rejects.toThrow(/ERR_TLS_CERT_ALTNAME_INVALID|does not match/)
    })
  })

  describe('Constants & Defenses', () => {
    it('defines 1 MB default body size limit', () => {
      expect(MAX_SIEM_RESPONSE_BYTES).toBe(1024 * 1024)
    })

    it('defines 8,000ms default delivery timeout', () => {
      expect(DEFAULT_SIEM_TIMEOUT_MS).toBe(8000)
    })
  })
})
