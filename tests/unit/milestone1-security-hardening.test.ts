import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetUser = vi.fn()
const mockAdminFrom = vi.fn()
const mockSaveLocalFileStream = vi.fn()
const mockCreateRazorpayOrder = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
  }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
}))

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentTenantId: async () => 'tenant-123',
}))

vi.mock('@/lib/storage/local-storage', async () => {
  const actual = await vi.importActual<typeof import('@/lib/storage/local-storage')>(
    '@/lib/storage/local-storage',
  )
  return {
    ...actual,
    saveLocalFileStream: mockSaveLocalFileStream,
  }
})

vi.mock('@/lib/payments/m9/razorpay-adapter', () => ({
  isRazorpayConfigured: () => true,
  isRazorpaySandboxConfigured: () => true,
  createRazorpayOrder: mockCreateRazorpayOrder,
  verifyRazorpayPaymentSignature: () => true,
}))

describe('Milestone 1 Security Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('computes per-plan storage quotas and allows unlimited for internal billing', async () => {
    const { getTenantStorageQuotaBytes } = await import('@/lib/storage/local-storage')
    expect(getTenantStorageQuotaBytes('free', 'paid')).toBe(1024 * 1024 * 1024)
    expect(getTenantStorageQuotaBytes('starter', 'paid')).toBe(10 * 1024 * 1024 * 1024)
    expect(getTenantStorageQuotaBytes('free', 'internal')).toBeNull()
  })

  it('blocks /api/storage/upload for students who are not teacher/admin of the tenant', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-student' } }, error: null })
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'tenant_users') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { role: 'student' } }),
                }),
              }),
            }),
          }),
        }
      }
      if (table === 'super_admins') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null }),
            }),
          }),
        }
      }
      if (table === 'tenants') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'tenant-123', plan: 'pro', billing_mode: 'paid', status: 'active' } }),
            }),
          }),
        }
      }
      return {}
    })

    const { POST } = await import('@/app/api/storage/upload/route')
    const form = new FormData()
    form.append('file', new File(['hello'], 'thumb.png', { type: 'image/png' }))
    form.append('bucket', 'course-images')
    form.append('tenantId', 'tenant-123')

    const req = new Request('http://localhost/api/storage/upload', { method: 'POST', body: form })
    const res = await POST(req as never)
    expect(res.status).toBe(403)
    expect(mockSaveLocalFileStream).not.toHaveBeenCalled()
  })

  it('rejects /api/storage/upload when tenant plan storage quota is exceeded', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-teacher' } }, error: null })
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'tenant_users') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { role: 'teacher' } }),
                }),
              }),
            }),
          }),
        }
      }
      if (table === 'super_admins') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null }),
            }),
          }),
        }
      }
      if (table === 'tenants') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'tenant-123', plan: 'free', billing_mode: 'paid', status: 'active' } }),
            }),
          }),
        }
      }
      if (table === 'tenant_assets') {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({ data: [{ size_bytes: 1024 * 1024 * 1024 }] }),
            }),
          }),
        }
      }
      return {}
    })

    const { POST } = await import('@/app/api/storage/upload/route')
    const form = new FormData()
    form.append('file', new File(['hello'], 'thumb.png', { type: 'image/png' }))
    form.append('bucket', 'course-images')
    form.append('tenantId', 'tenant-123')

    const req = new Request('http://localhost/api/storage/upload', { method: 'POST', body: form })
    const res = await POST(req as never)
    expect(res.status).toBe(413)
    expect(mockSaveLocalFileStream).not.toHaveBeenCalled()
  })

  it('rejects Razorpay create-order without productId or planId and ignores client amount', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-buyer' } }, error: null })
    const { POST } = await import('@/app/api/payments/razorpay/create-order/route')

    const req = new Request('http://localhost/api/payments/razorpay/create-order', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 1 }),
    })
    const res = await POST(req as never)
    expect(res.status).toBe(400)
    expect(mockCreateRazorpayOrder).not.toHaveBeenCalled()
  })

  it('computes Razorpay order amount server-side from product price', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-buyer' } }, error: null })
    mockCreateRazorpayOrder.mockResolvedValue({ id: 'order_rzp_1', amount: 299900, currency: 'INR' })

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { product_id: 42, name: 'Python Bootcamp', price: 2999, currency: 'INR', status: 'active' },
                  }),
                }),
              }),
            }),
          }),
        }
      }
      if (table === 'product_courses') {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: { course_id: 7 } }),
              }),
            }),
          }),
        }
      }
      if (table === 'payment_orchestration_orders') {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'orch-1' }, error: null }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: null }),
          }),
        }
      }
      return {}
    })

    const { POST } = await import('@/app/api/payments/razorpay/create-order/route')
    const req = new Request('http://localhost/api/payments/razorpay/create-order', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ productId: 42, amount: 1 }),
    })
    const res = await POST(req as never)
    expect(res.status).toBe(200)
    expect(mockCreateRazorpayOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        amountPaise: 299900,
        currency: 'INR',
      }),
    )
  })
})
