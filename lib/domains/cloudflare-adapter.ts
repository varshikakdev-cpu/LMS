/**
 * Cloudflare for SaaS Adapter (Milestone 5 Slice 5.2).
 *
 * Implements the provider abstraction for Cloudflare for SaaS Custom Hostnames API,
 * providing both live API execution with retries and a deterministic mock provider
 * for CI, local development, and automated test execution.
 */

import type { CloudflareCustomHostnameResponse } from './types'

export interface CloudflareSaasClient {
  createCustomHostname(hostname: string): Promise<CloudflareCustomHostnameResponse>
  getCustomHostname(customHostnameId: string): Promise<CloudflareCustomHostnameResponse>
  deleteCustomHostname(customHostnameId: string): Promise<boolean>
}

/**
 * Live Cloudflare for SaaS Client communicating with api.cloudflare.com.
 */
export class CloudflareSaasLiveClient implements CloudflareSaasClient {
  private zoneId: string
  private apiToken: string
  private baseUrl = 'https://api.cloudflare.com/client/v4'

  constructor(zoneId: string, apiToken: string) {
    this.zoneId = zoneId
    this.apiToken = apiToken
  }

  private async fetchWithRetry(url: string, options: RequestInit, maxRetries = 3): Promise<Response> {
    let lastError: Error | null = null
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch(url, {
          ...options,
          headers: {
            Authorization: `Bearer ${this.apiToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(options.headers || {}),
          },
        })

        if (res.status === 429 || res.status >= 500) {
          const waitMs = Math.min(1000 * Math.pow(2, attempt), 4000)
          await new Promise((r) => setTimeout(r, waitMs))
          continue
        }
        return res
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err))
        const waitMs = Math.min(1000 * Math.pow(2, attempt), 4000)
        await new Promise((r) => setTimeout(r, waitMs))
      }
    }
    throw lastError || new Error('Cloudflare API request failed after retries')
  }

  async createCustomHostname(hostname: string): Promise<CloudflareCustomHostnameResponse> {
    const url = `${this.baseUrl}/zones/${this.zoneId}/custom_hostnames`
    const body = {
      hostname,
      ssl: {
        method: 'txt',
        type: 'dv',
        settings: {
          min_tls_version: '1.2',
          http2: 'on',
        },
      },
    }

    const res = await this.fetchWithRetry(url, {
      method: 'POST',
      body: JSON.stringify(body),
    })

    const data = await res.json()
    if (!res.ok || !data.success) {
      const errorMsg = data.errors?.map((e: { message: string }) => e.message).join(', ') || 'Cloudflare error'
      throw new Error(`Failed to create custom hostname: ${errorMsg}`)
    }

    const r = data.result
    return {
      id: r.id,
      hostname: r.hostname,
      status: r.status,
      ownershipVerification: r.ownership_verification
        ? {
            type: r.ownership_verification.type || 'txt',
            name: r.ownership_verification.name,
            value: r.ownership_verification.value,
          }
        : null,
      ssl: {
        id: r.ssl?.id || r.id,
        status: r.ssl?.status || 'pending_validation',
        method: r.ssl?.method || 'txt',
        txtName: r.ssl?.txt_name,
        txtValue: r.ssl?.txt_value,
      },
      verificationErrors: r.verification_errors || [],
    }
  }

  async getCustomHostname(customHostnameId: string): Promise<CloudflareCustomHostnameResponse> {
    const url = `${this.baseUrl}/zones/${this.zoneId}/custom_hostnames/${customHostnameId}`
    const res = await this.fetchWithRetry(url, { method: 'GET' })

    const data = await res.json()
    if (!res.ok || !data.success) {
      const errorMsg = data.errors?.map((e: { message: string }) => e.message).join(', ') || 'Cloudflare error'
      throw new Error(`Failed to retrieve custom hostname: ${errorMsg}`)
    }

    const r = data.result
    return {
      id: r.id,
      hostname: r.hostname,
      status: r.status,
      ownershipVerification: r.ownership_verification
        ? {
            type: r.ownership_verification.type || 'txt',
            name: r.ownership_verification.name,
            value: r.ownership_verification.value,
          }
        : null,
      ssl: {
        id: r.ssl?.id || r.id,
        status: r.ssl?.status || 'pending_validation',
        method: r.ssl?.method || 'txt',
        txtName: r.ssl?.txt_name,
        txtValue: r.ssl?.txt_value,
      },
      verificationErrors: r.verification_errors || [],
    }
  }

  async deleteCustomHostname(customHostnameId: string): Promise<boolean> {
    const url = `${this.baseUrl}/zones/${this.zoneId}/custom_hostnames/${customHostnameId}`
    const res = await this.fetchWithRetry(url, { method: 'DELETE' })
    const data = await res.json()
    return res.ok && data.success
  }
}

/**
 * Deterministic Mock Cloudflare for SaaS Client for testing and CI.
 */
export class MockCloudflareSaasClient implements CloudflareSaasClient {
  private hostnames = new Map<
    string,
    {
      id: string
      hostname: string
      status: 'active' | 'pending' | 'pending_validation' | 'error' | 'moved'
      ownershipVerification: { type: 'txt'; name: string; value: string } | null
      ssl: {
        id: string
        status: 'active' | 'pending_validation' | 'initializing' | 'failed'
        method: 'txt'
        txtName?: string
        txtValue?: string
      }
      verificationErrors?: string[]
      verificationAttempts: number
    }
  >()

  private mode: 'auto_verify' | 'staged_verify' | 'fail_verify' | 'network_error' = 'auto_verify'

  constructor(mode: 'auto_verify' | 'staged_verify' | 'fail_verify' | 'network_error' = 'auto_verify') {
    this.mode = mode
  }

  setMode(mode: 'auto_verify' | 'staged_verify' | 'fail_verify' | 'network_error') {
    this.mode = mode
  }

  async createCustomHostname(hostname: string): Promise<CloudflareCustomHostnameResponse> {
    if (this.mode === 'network_error') {
      throw new Error('Cloudflare network timeout (504 Gateway Timeout)')
    }

    const id = `ch_mock_${Math.random().toString(36).substring(2, 10)}`
    const token = Math.random().toString(36).substring(2, 12)

    const record = {
      id,
      hostname,
      status: 'pending' as const,
      ownershipVerification: {
        type: 'txt' as const,
        name: `_cf-custom-hostname.${hostname}`,
        value: `cf-token-${token}`,
      },
      ssl: {
        id: `ssl_${id}`,
        status: 'pending_validation' as const,
        method: 'txt' as const,
        txtName: `_ca-token.${hostname}`,
        txtValue: `dcv-token-${token}`,
      },
      verificationErrors: [],
      verificationAttempts: 0,
    }

    this.hostnames.set(id, record)
    return { ...record }
  }

  async getCustomHostname(customHostnameId: string): Promise<CloudflareCustomHostnameResponse> {
    if (this.mode === 'network_error') {
      throw new Error('Cloudflare network timeout')
    }

    const entry = this.hostnames.get(customHostnameId)
    if (!entry) {
      throw new Error(`Custom hostname ${customHostnameId} not found`)
    }

    entry.verificationAttempts += 1

    if (this.mode === 'auto_verify') {
      entry.status = 'active'
      entry.ssl.status = 'active'
      entry.ownershipVerification = null
    } else if (this.mode === 'staged_verify') {
      if (entry.verificationAttempts === 1) {
        entry.status = 'pending'
        entry.ssl.status = 'initializing'
      } else {
        entry.status = 'active'
        entry.ssl.status = 'active'
      }
    } else if (this.mode === 'fail_verify') {
      entry.status = 'error'
      entry.ssl.status = 'failed'
      entry.verificationErrors = ['DNS verification failed: TXT record not found at target']
    }

    return { ...entry }
  }

  async deleteCustomHostname(customHostnameId: string): Promise<boolean> {
    return this.hostnames.delete(customHostnameId)
  }
}

// Global singleton instance for testing / dev state preservation
let mockClientInstance: MockCloudflareSaasClient | null = null

export function getMockCloudflareSaasClient(): MockCloudflareSaasClient {
  if (!mockClientInstance) {
    mockClientInstance = new MockCloudflareSaasClient()
  }
  return mockClientInstance
}

/**
 * Returns the appropriate Cloudflare for SaaS client.
 */
export function getCloudflareSaasClient(): CloudflareSaasClient {
  const zoneId = process.env.CLOUDFLARE_ZONE_ID?.trim()
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || process.env.CF_DNS_API_TOKEN)?.trim()

  if (process.env.NODE_ENV === 'production' && zoneId && apiToken) {
    return new CloudflareSaasLiveClient(zoneId, apiToken)
  }

  return getMockCloudflareSaasClient()
}
