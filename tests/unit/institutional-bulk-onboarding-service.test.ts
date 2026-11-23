/**
 * Institutional Bulk Onboarding Service & Lifecycle Tests
 * Milestone 5 Slice 5.5
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  isLegalJobTransition,
  createImportJob,
  approveAndQueueImportJob,
  cancelImportJob,
  processImportJob,
} from '@/lib/onboarding/onboarding-service'
import type { ImportJobStatus } from '@/lib/onboarding/types'

// Mock Supabase admin client
const mockAdmin = {
  from: vi.fn(),
}

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => mockAdmin,
  verifyAdminAccess: vi.fn().mockResolvedValue({ userId: 'admin-1', tenantId: 'tenant-1' }),
}))

vi.mock('@/lib/institution/institution-service', () => ({
  recordInstitutionAuditEvent: vi.fn().mockResolvedValue({ id: 'audit-1' }),
}))

vi.mock('@/lib/tenant/invitations', () => ({
  issueInvitation: vi.fn().mockImplementation(async ({ email }: { email: string }) => {
    if (email === 'fail@college.edu') {
      return { ok: false, error: 'Database error', emailSent: false, joinUrl: '' }
    }
    return { ok: true, emailSent: false, joinUrl: 'https://test.edu/join-school' }
  }),
}))

describe('Institutional Bulk Onboarding State Machine & Service (Slice 5.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Legal Transition Matrix', () => {
    it('permits valid transitions along the happy path', () => {
      expect(isLegalJobTransition('draft', 'validated')).toBe(true)
      expect(isLegalJobTransition('validated', 'awaiting_approval')).toBe(true)
      expect(isLegalJobTransition('awaiting_approval', 'queued')).toBe(true)
      expect(isLegalJobTransition('queued', 'processing')).toBe(true)
      expect(isLegalJobTransition('processing', 'completed')).toBe(true)
      expect(isLegalJobTransition('processing', 'partially_completed')).toBe(true)
      expect(isLegalJobTransition('processing', 'failed')).toBe(true)
    })

    it('permits cancellation from pre-processing states', () => {
      expect(isLegalJobTransition('draft', 'cancelled')).toBe(true)
      expect(isLegalJobTransition('validated', 'cancelled')).toBe(true)
      expect(isLegalJobTransition('awaiting_approval', 'cancelled')).toBe(true)
      expect(isLegalJobTransition('queued', 'cancelled')).toBe(true)
    })

    it('prohibits illegal or backwards transitions', () => {
      expect(isLegalJobTransition('completed', 'draft')).toBe(false)
      expect(isLegalJobTransition('completed', 'queued')).toBe(false)
      expect(isLegalJobTransition('cancelled', 'processing')).toBe(false)
      expect(isLegalJobTransition('draft', 'processing')).toBe(false)
      expect(isLegalJobTransition('processing', 'draft')).toBe(false)
    })

    it('permits retrying partially completed or failed jobs', () => {
      expect(isLegalJobTransition('partially_completed', 'queued')).toBe(true)
      expect(isLegalJobTransition('failed', 'queued')).toBe(true)
    })
  })

  describe('Import Job Creation & Quota Validation', () => {
    it('creates import job and evaluates seat requirements accurately', async () => {
      const csv = `email,full_name,student_id
student1@college.edu,Alex Rivera,001245
student2@college.edu,Jordan Lee,001246
`
      // Mock job insert
      const insertJobMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: { id: 'job-1', tenant_id: 'tenant-1', status: 'draft' },
            error: null,
          }),
        }),
      })

      // Mock tenant seat quota query
      const selectTenantMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { seat_quota: 50 },
              error: null,
            }),
          }),
        }),
      })

      // Mock active members count (10)
      const selectUsersCountMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ count: 10, error: null }),
          }),
        }),
      })

      // Mock pending invitations count (5)
      const selectInvitesCountMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ count: 5, error: null }),
          }),
        }),
      })

      // Mock cohorts
      const selectCohortsMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
      })

      // Mock existing members
      const selectMembersMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ data: [], error: null }),
        }),
      })

      // Mock rows insert
      const insertRowsMock = vi.fn().mockReturnValue({
        select: vi.fn().mockResolvedValue({
          data: [
            { id: 'row-1', row_number: 1, normalized_email: 'student1@college.edu', validation_status: 'valid' },
            { id: 'row-2', row_number: 2, normalized_email: 'student2@college.edu', validation_status: 'valid' },
          ],
          error: null,
        }),
      })

      // Mock job update
      const updateJobMock = vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      })

      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'institutional_import_jobs') {
          return { insert: insertJobMock, update: updateJobMock }
        }
        if (table === 'tenants') return selectTenantMock()
        if (table === 'tenant_users') return selectUsersCountMock()
        if (table === 'tenant_invitations') return selectInvitesCountMock()
        if (table === 'tenant_cohorts') return selectCohortsMock()
        if (table === 'institutional_import_rows') return { insert: insertRowsMock }
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis() }
      })

      const res = await createImportJob({
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        importType: 'learner',
        filename: 'students.csv',
        fileSizeBytes: 1024,
        csvContent: csv,
      })

      expect(res.ok).toBe(true)
      expect(res.job?.id).toBe('job-1')
      expect(res.summary?.totalRows).toBe(2)
      expect(res.summary?.validRows).toBe(2)
      expect(res.summary?.seatsRequired).toBe(2)
      expect(res.summary?.seatsAvailable).toBe(35) // 50 - (10 + 5)
      expect(res.summary?.quotaExceeded).toBe(false)
      expect(res.summary?.canApprove).toBe(true)
    })

    it('detects quota shortage and blocks premature approval', async () => {
      // Mock tenant with quota 10 and 10 active seats (0 available)
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'institutional_import_jobs') {
          return {
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: { id: 'job-quota-fail', tenant_id: 'tenant-1', status: 'draft' },
                }),
              }),
            }),
            update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          }
        }
        if (table === 'tenants') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: { seat_quota: 10 } }),
              }),
            }),
          }
        }
        if (table === 'tenant_users') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({ count: 10 }),
              }),
            }),
          }
        }
        if (table === 'tenant_invitations') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({ count: 0 }),
              }),
            }),
          }
        }
        if (table === 'tenant_cohorts') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({ data: [] }),
              }),
            }),
          }
        }
        if (table === 'institutional_import_rows') {
          return {
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockResolvedValue({ data: [] }),
            }),
          }
        }
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis() }
      })

      const csv = `email,full_name\nstudent@test.edu,Alex Rivera\n`
      const res = await createImportJob({
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        importType: 'learner',
        filename: 'students.csv',
        fileSizeBytes: 500,
        csvContent: csv,
      })

      expect(res.ok).toBe(true)
      expect(res.summary?.seatsAvailable).toBe(0)
      expect(res.summary?.seatsRequired).toBe(1)
      expect(res.summary?.quotaExceeded).toBe(true)
      expect(res.summary?.canApprove).toBe(false)
    })
  })

  describe('Duplicate & Suspended Identity Protections', () => {
    it('detects duplicate emails within the same CSV upload', async () => {
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'institutional_import_jobs') {
          return {
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: { id: 'job-dup', status: 'draft' } }),
              }),
            }),
            update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          }
        }
        if (table === 'tenants') {
          return { select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: { seat_quota: 50 } }) }) }) }
        }
        if (table === 'tenant_users' || table === 'tenant_invitations') {
          return { select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ count: 0 }) }) }) }
        }
        if (table === 'tenant_cohorts') {
          return { select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ data: [] }) }) }) }
        }
        if (table === 'institutional_import_rows') {
          return { insert: vi.fn().mockReturnValue({ select: vi.fn().mockResolvedValue({ data: [] }) }) }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const csv = `email,full_name
student1@college.edu,Alex First
student1@college.edu,Alex Duplicate
`
      const res = await createImportJob({
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        importType: 'learner',
        filename: 'dups.csv',
        fileSizeBytes: 200,
        csvContent: csv,
      })

      expect(res.ok).toBe(true)
      expect(res.summary?.validRows).toBe(1)
      expect(res.summary?.duplicatesInFile).toBe(1)
      expect(res.summary?.seatsRequired).toBe(1)
    })
  })

  describe('Worker Recovery & Partial Failure Retries', () => {
    it('processes queued job and transitions to partially_completed when some rows fail', async () => {
      const updateJobMock = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })
      const updateRowMock = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) })

      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'institutional_import_jobs') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'job-part', tenant_id: 'tenant-1', status: 'queued' },
                    error: null,
                  }),
                }),
              }),
            }),
            update: updateJobMock,
          }
        }
        if (table === 'institutional_import_rows') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                in: vi.fn().mockReturnValue({
                  order: vi.fn().mockResolvedValue({
                    data: [
                      {
                        id: 'row-1',
                        job_id: 'job-part',
                        row_number: 1,
                        normalized_email: 'success@college.edu',
                        resolved_role: 'student',
                        validation_status: 'valid',
                        processing_status: 'pending',
                      },
                      {
                        id: 'row-2',
                        job_id: 'job-part',
                        row_number: 2,
                        normalized_email: 'fail@college.edu',
                        resolved_role: 'student',
                        validation_status: 'valid',
                        processing_status: 'pending',
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
            update: updateRowMock,
          }
        }
        if (table === 'tenant_invitations') {
          return {
            insert: vi.fn().mockImplementation((payload: { email: string }) => {
              if (payload.email === 'fail@college.edu') {
                return { select: vi.fn().mockResolvedValue({ data: null, error: { message: 'Database error' } }) }
              }
              return { select: vi.fn().mockResolvedValue({ data: [{ id: 'inv-1' }], error: null }) }
            }),
          }
        }
        if (table === 'profiles') {
          return { select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: null }) }) }) }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const result = await processImportJob({
        jobId: 'job-part',
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        sendEmails: false,
      })

      expect(result.jobId).toBe('job-part')
      expect(result.successfulRows).toBe(1)
      expect(result.failedRows).toBe(1)
      expect(result.status).toBe('partially_completed')
      expect(updateJobMock).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'partially_completed',
          successful_row_count: 1,
          failed_row_count: 1,
        })
      )
    })

    it('allows retrying partially_completed job and only processes pending/failed rows', async () => {
      const inMock = vi.fn().mockReturnValue({
        order: vi.fn().mockResolvedValue({
          data: [
            {
              id: 'row-2',
              job_id: 'job-part',
              row_number: 2,
              normalized_email: 'retry_success@college.edu',
              resolved_role: 'student',
              validation_status: 'valid',
              processing_status: 'failed',
            },
          ],
          error: null,
        }),
      })

      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'institutional_import_jobs') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({
                    data: { id: 'job-part', tenant_id: 'tenant-1', status: 'partially_completed' },
                    error: null,
                  }),
                }),
              }),
            }),
            update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          }
        }
        if (table === 'institutional_import_rows') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                in: inMock,
              }),
            }),
            update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
          }
        }
        if (table === 'tenant_invitations') {
          return {
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockResolvedValue({ data: [{ id: 'inv-retried' }], error: null }),
            }),
          }
        }
        if (table === 'profiles') {
          return { select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: null }) }) }) }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const result = await processImportJob({
        jobId: 'job-part',
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        sendEmails: false,
      })

      expect(inMock).toHaveBeenCalledWith('processing_status', ['pending', 'failed'])
      expect(result.successfulRows).toBe(1)
      expect(result.failedRows).toBe(0)
      expect(result.status).toBe('completed')
    })
  })
})
