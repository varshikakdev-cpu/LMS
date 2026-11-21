import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getInstitutionSeatUtilization } from '@/lib/institution/institution-service'
import { createAdminClient } from '@/lib/supabase/admin'

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

describe('Institution Seat Quota & Utilization Model (Milestone 5 Slice 5.1)', () => {
  const tenantId = '00000000-0000-0000-0000-000000000001'

  beforeEach(() => {
    vi.clearAllMocks()
  })

  function mockSupabaseResponses({
    seatQuota = 50,
    activeCount = 10,
    pendingCount = 5,
  }: {
    seatQuota?: number
    activeCount?: number
    pendingCount?: number
  }) {
    const mockFrom = vi.fn().mockImplementation((table: string) => {
      if (table === 'tenants') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { seat_quota: seatQuota },
                error: null,
              }),
            }),
          }),
        }
      }
      if (table === 'tenant_users') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({
                count: activeCount,
                error: null,
              }),
            }),
          }),
        }
      }
      if (table === 'tenant_invitations') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({
                count: pendingCount,
                error: null,
              }),
            }),
          }),
        }
      }
      return {}
    })

    vi.mocked(createAdminClient).mockReturnValue({
      from: mockFrom,
    } as unknown as ReturnType<typeof createAdminClient>)
  }

  it('calculates normal utilization below threshold (<75%)', async () => {
    mockSupabaseResponses({ seatQuota: 100, activeCount: 20, pendingCount: 10 })
    const res = await getInstitutionSeatUtilization(tenantId)

    expect(res.seatQuota).toBe(100)
    expect(res.activeSeats).toBe(20)
    expect(res.invitedSeats).toBe(10)
    expect(res.availableSeats).toBe(70)
    expect(res.utilizationPercent).toBe(30)
    expect(res.isNearLimit).toBe(false)
    expect(res.isAtLimit).toBe(false)
  })

  it('flags near-limit warning when utilization reaches or exceeds 90%', async () => {
    mockSupabaseResponses({ seatQuota: 100, activeCount: 85, pendingCount: 5 })
    const res = await getInstitutionSeatUtilization(tenantId)

    expect(res.seatQuota).toBe(100)
    expect(res.activeSeats + res.invitedSeats).toBe(90)
    expect(res.availableSeats).toBe(10)
    expect(res.utilizationPercent).toBe(90)
    expect(res.isNearLimit).toBe(true)
    expect(res.isAtLimit).toBe(false)
  })

  it('flags at-limit status when 100% capacity is reached', async () => {
    mockSupabaseResponses({ seatQuota: 50, activeCount: 45, pendingCount: 5 })
    const res = await getInstitutionSeatUtilization(tenantId)

    expect(res.seatQuota).toBe(50)
    expect(res.availableSeats).toBe(0)
    expect(res.utilizationPercent).toBe(100)
    expect(res.isNearLimit).toBe(true)
    expect(res.isAtLimit).toBe(true)
  })

  it('safely clamps available seats to zero if over-allocated', async () => {
    // Edge condition: active + pending exceeds quota due to race condition or admin quota downgrade
    mockSupabaseResponses({ seatQuota: 50, activeCount: 52, pendingCount: 2 })
    const res = await getInstitutionSeatUtilization(tenantId)

    expect(res.availableSeats).toBe(0)
    expect(res.isAtLimit).toBe(true)
    expect(res.utilizationPercent).toBe(100) // Clamped at 100% for display
  })

  it('defaults gracefully to 50 seats when seat_quota is null or zero', async () => {
    mockSupabaseResponses({ seatQuota: 0, activeCount: 5, pendingCount: 0 })
    const res = await getInstitutionSeatUtilization(tenantId)

    expect(res.seatQuota).toBe(50)
    expect(res.availableSeats).toBe(45)
    expect(res.utilizationPercent).toBe(10)
  })

  it('handles small boundary quota (1 seat) correctly', async () => {
    mockSupabaseResponses({ seatQuota: 1, activeCount: 1, pendingCount: 0 })
    const res = await getInstitutionSeatUtilization(tenantId)

    expect(res.seatQuota).toBe(1)
    expect(res.availableSeats).toBe(0)
    expect(res.utilizationPercent).toBe(100)
    expect(res.isAtLimit).toBe(true)
  })
})
