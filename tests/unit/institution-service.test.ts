import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  updateInstitutionBranding,
  updateInstitutionProfile,
  updateInstitutionDepartments,
  recordInstitutionAuditEvent,
  getInstitutionAuditLogs,
  getInstitutionOverview,
} from '@/lib/institution/institution-service'
import { createAdminClient } from '@/lib/supabase/admin'

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(),
}))

describe('Institution Core Service & Audit Trail (Milestone 5 Slice 5.1)', () => {
  const tenantId = '00000000-0000-0000-0000-000000000001'
  const actor = { id: 'admin-uuid-1', email: 'admin@institution.edu' }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('updateInstitutionBranding', () => {
    it('accepts valid hex colors and logo URL, then audits the event', async () => {
      const mockUpdate = vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: {
                name: 'MIT Online',
                logo_url: 'https://mit.edu/logo.png',
                brand_primary: '#2563eb',
                brand_secondary: '#7c3aed',
                brand_font: 'Inter',
                description: 'World-class online learning.',
              },
              error: null,
            }),
          }),
        }),
      })

      const mockInsertAudit = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: { id: 'audit-log-uuid-1' },
            error: null,
          }),
        }),
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockImplementation((table: string) => {
          if (table === 'tenants') return { update: mockUpdate }
          if (table === 'tenant_audit_logs') return { insert: mockInsertAudit }
          return {}
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await updateInstitutionBranding(
        tenantId,
        {
          brandPrimary: '#2563eb',
          brandSecondary: '#7c3aed',
          logoUrl: 'https://mit.edu/logo.png',
          brandFont: 'Inter',
        },
        actor
      )

      expect(res.ok).toBe(true)
      expect(res.branding?.brandPrimary).toBe('#2563eb')
      expect(mockInsertAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          tenant_id: tenantId,
          action: 'institution.branding_updated',
          resource_type: 'branding',
        })
      )
    })

    it('rejects invalid primary hex code without touching database', async () => {
      const res = await updateInstitutionBranding(
        tenantId,
        { brandPrimary: 'invalid-hex' },
        actor
      )
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Invalid primary brand hex color')
      expect(createAdminClient).not.toHaveBeenCalled()
    })

    it('rejects unsafe logo URL (e.g. javascript:) without touching database', async () => {
      const res = await updateInstitutionBranding(
        tenantId,
        { logoUrl: 'javascript:alert(1)' },
        actor
      )
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Invalid logo URL')
      expect(createAdminClient).not.toHaveBeenCalled()
    })
  })

  describe('updateInstitutionProfile', () => {
    it('validates contact email and updates profile with audit log', async () => {
      const mockUpdate = vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      })
      const mockInsertAudit = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { id: 'audit-1' }, error: null }),
        }),
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockImplementation((table: string) => {
          if (table === 'tenants') return { update: mockUpdate }
          if (table === 'tenant_audit_logs') return { insert: mockInsertAudit }
          return {}
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await updateInstitutionProfile(
        tenantId,
        {
          contactEmail: 'admissions@stanford.edu',
          contactPhone: '+1 650 723 2300',
          description: 'Stanford Online Center',
        },
        actor
      )

      expect(res.ok).toBe(true)
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          contact_email: 'admissions@stanford.edu',
        })
      )
      expect(mockInsertAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'institution.profile_updated',
        })
      )
    })

    it('rejects malformed contact email', async () => {
      const res = await updateInstitutionProfile(
        tenantId,
        { contactEmail: 'not-an-email' },
        actor
      )
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Invalid contact email address')
    })
  })

  describe('updateInstitutionDepartments', () => {
    it('sanitizes department codes to uppercase and records audit entry', async () => {
      const mockUpdate = vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      })
      const mockInsertAudit = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { id: 'audit-dept' }, error: null }),
        }),
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockImplementation((table: string) => {
          if (table === 'tenants') return { update: mockUpdate }
          if (table === 'tenant_audit_logs') return { insert: mockInsertAudit }
          return {}
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const res = await updateInstitutionDepartments(
        tenantId,
        [
          {
            id: 'dept-1',
            name: 'Computer Science',
            code: 'cs',
            leadEmail: 'chair@cs.edu',
            createdAt: '2026-11-20T10:00:00Z',
          },
        ],
        actor
      )

      expect(res.ok).toBe(true)
      expect(mockUpdate).toHaveBeenCalledWith({
        departments: [
          expect.objectContaining({
            name: 'Computer Science',
            code: 'CS', // Uppercased
          }),
        ],
      })
    })

    it('rejects department without name or code', async () => {
      const res = await updateInstitutionDepartments(
        tenantId,
        [{ id: '1', name: '', code: 'CS', createdAt: '' }],
        actor
      )
      expect(res.ok).toBe(false)
      expect(res.error).toContain('Department name and code are required')
    })
  })

  describe('getInstitutionAuditLogs', () => {
    it('returns formatted audit logs with pagination limits', async () => {
      const mockRows = [
        {
          id: 'log-1',
          tenant_id: tenantId,
          actor_id: 'actor-1',
          actor_email: 'admin@mit.edu',
          action: 'institution.branding_updated',
          resource_type: 'branding',
          resource_id: tenantId,
          details: { brandPrimary: '#2563eb' },
          ip_address: '127.0.0.1',
          created_at: '2026-11-21T10:00:00Z',
        },
      ]

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                range: vi.fn().mockResolvedValue({
                  data: mockRows,
                  error: null,
                }),
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const logs = await getInstitutionAuditLogs(tenantId, { limit: 10, offset: 0 })
      expect(logs).toHaveLength(1)
      expect(logs[0].action).toBe('institution.branding_updated')
      expect(logs[0].actorEmail).toBe('admin@mit.edu')
    })
  })

  describe('recordInstitutionAuditEvent', () => {
    it('successfully inserts an audit record and returns its id', async () => {
      const mockInsert = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: { id: 'audit-event-123' },
            error: null,
          }),
        }),
      })

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockReturnValue({ insert: mockInsert }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const id = await recordInstitutionAuditEvent({
        tenantId,
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'institution.settings_updated',
        resourceType: 'settings',
        details: { key: 'value' },
      })

      expect(id).toBe('audit-event-123')
      expect(mockInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          tenant_id: tenantId,
          action: 'institution.settings_updated',
        })
      )
    })
  })

  describe('getInstitutionOverview', () => {
    it('returns complete assembled overview data with DB counts', async () => {
      const mockTenant = {
        name: 'MIT Online',
        slug: 'mit-online',
        status: 'active',
        country: 'US',
        contact_email: 'info@mit.edu',
        contact_phone: '+1 617 253 1000',
        description: 'Pioneering open learning.',
        seat_quota: 100,
        onboarding_step: 'completed',
        created_at: '2026-01-01T00:00:00Z',
        departments: [{ id: 'd1', name: 'CS', code: 'CS', createdAt: '2026-01-01' }],
        logo_url: 'https://mit.edu/logo.png',
        brand_primary: '#2563eb',
        brand_secondary: '#7c3aed',
        brand_font: 'Inter',
      }

      vi.mocked(createAdminClient).mockReturnValue({
        from: vi.fn().mockImplementation((table: string) => {
          if (table === 'tenants') {
            return {
              select: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({ data: mockTenant, error: null }),
                }),
              }),
            }
          }
          if (table === 'tenant_users' || table === 'tenant_invitations' || table === 'courses') {
            return {
              select: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockReturnValue({
                    eq: vi.fn().mockResolvedValue({ count: 5, error: null }),
                    is: vi.fn().mockResolvedValue({ count: 12, error: null }),
                  }),
                  in: vi.fn().mockReturnValue({
                    eq: vi.fn().mockResolvedValue({ count: 3, error: null }),
                  }),
                  is: vi.fn().mockResolvedValue({ count: 12, error: null }),
                }),
              }),
            }
          }
          return {}
        }),
      } as unknown as ReturnType<typeof createAdminClient>)

      const overview = await getInstitutionOverview(tenantId)
      expect(overview).not.toBeNull()
      if (overview) {
        expect(overview.profile.name).toBe('MIT Online')
        expect(overview.branding.brandPrimary).toBe('#2563eb')
        expect(overview.seats.seatQuota).toBe(100)
      }
    })
  })
})
