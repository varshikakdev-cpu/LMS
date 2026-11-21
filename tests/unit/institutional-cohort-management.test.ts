/**
 * Institutional Cohort Management & Group Assignment Tests
 * Milestone 5 Slice 5.5
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createCohort,
  getCohorts,
  addCohortMember,
  assignCohortInstructor,
  assignCourseToCohort,
  archiveCohort,
} from '@/lib/onboarding/onboarding-service'

const mockAdmin = {
  from: vi.fn(),
  rpc: vi.fn(),
}

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => mockAdmin,
  verifyAdminAccess: vi.fn().mockResolvedValue({ userId: 'admin-1', tenantId: 'tenant-1' }),
}))

vi.mock('@/lib/institution/institution-service', () => ({
  recordInstitutionAuditEvent: vi.fn().mockResolvedValue({ id: 'audit-1' }),
}))

describe('Academic Cohort Management & Course Assignments (Slice 5.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('Cohort Creation & Listing', () => {
    it('creates cohort with uppercase code and default active status', async () => {
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'tenant_cohorts') {
          return {
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: {
                    id: 'cohort-1',
                    tenant_id: 'tenant-1',
                    name: 'Computer Science 101',
                    code: 'CS-101',
                    academic_period: 'Fall 2026',
                    description: 'Intro to programming',
                    status: 'active',
                    created_by: 'admin-1',
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  },
                  error: null,
                }),
              }),
            }),
          }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const res = await createCohort({
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        name: 'Computer Science 101',
        code: 'cs-101', // should be normalized to uppercase
        academicPeriod: 'Fall 2026',
        description: 'Intro to programming',
      })

      expect(res.ok).toBe(true)
      expect(res.cohort?.name).toBe('Computer Science 101')
      expect(res.cohort?.code).toBe('CS-101')
      expect(res.cohort?.status).toBe('active')
    })

    it('rejects cohort creation with duplicate code in same tenant', async () => {
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'tenant_cohorts') {
          return {
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: null,
                  error: { code: '23505', message: 'duplicate key' },
                }),
              }),
            }),
          }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const res = await createCohort({
        tenantId: 'tenant-1',
        actorId: 'admin-1',
        name: 'Duplicate Cohort',
        code: 'CS-101',
      })

      expect(res.ok).toBe(false)
      expect(res.error).toContain("Cohort code 'CS-101' already exists")
    })
  })

  describe('Cohort Member & Instructor Assignment', () => {
    it('prohibits assigning non-member or inactive users to a cohort', async () => {
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'tenant_cohorts') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'cohort-1' } }),
                }),
              }),
            }),
          }
        }
        if (table === 'tenant_users') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({ data: null }), // not a member
                }),
              }),
            }),
          }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const res = await addCohortMember({
        tenantId: 'tenant-1',
        cohortId: 'cohort-1',
        userId: 'outsider-user',
        actorId: 'admin-1',
      })

      expect(res.ok).toBe(false)
      expect(res.error).toContain('User must be an active institutional member')
    })

    it('prohibits assigning students as cohort instructors without teacher role', async () => {
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'tenant_users') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { role: 'student', status: 'active' }, // only student, not teacher
                  }),
                }),
              }),
            }),
          }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const res = await assignCohortInstructor({
        tenantId: 'tenant-1',
        cohortId: 'cohort-1',
        instructorId: 'student-user',
        actorId: 'admin-1',
      })

      expect(res.ok).toBe(false)
      expect(res.error).toContain('Instructor must have an active teacher or admin role')
    })

    it('assigns instructor successfully when user is a teacher', async () => {
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'tenant_users') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { role: 'teacher', status: 'active' },
                  }),
                }),
              }),
            }),
          }
        }
        if (table === 'tenant_cohort_instructors') {
          return {
            upsert: vi.fn().mockResolvedValue({ error: null }),
          }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const res = await assignCohortInstructor({
        tenantId: 'tenant-1',
        cohortId: 'cohort-1',
        instructorId: 'teacher-user',
        actorId: 'admin-1',
      })

      expect(res.ok).toBe(true)
    })
  })

  describe('Group Course Assignments', () => {
    it('assigns course to cohort members and reports enrolled and existing counts', async () => {
      mockAdmin.rpc.mockResolvedValue({
        data: [{ enrolled_count: 15, already_enrolled_count: 5 }],
        error: null,
      })

      const res = await assignCourseToCohort({
        tenantId: 'tenant-1',
        cohortId: 'cohort-1',
        courseId: 101,
        actorId: 'admin-1',
      })

      expect(res.ok).toBe(true)
      expect(res.enrolledCount).toBe(15)
      expect(res.alreadyEnrolledCount).toBe(5)
      expect(mockAdmin.rpc).toHaveBeenCalledWith('assign_course_to_cohort_members', {
        p_tenant_id: 'tenant-1',
        p_cohort_id: 'cohort-1',
        p_course_id: 101,
        p_actor_id: 'admin-1',
      })
    })

    it('fails group assignment when course is unauthorized or belongs to another tenant', async () => {
      mockAdmin.rpc.mockResolvedValue({
        data: null,
        error: { code: '42501', message: 'course_not_found_or_unauthorized' },
      })

      const res = await assignCourseToCohort({
        tenantId: 'tenant-1',
        cohortId: 'cohort-1',
        courseId: 999, // foreign course
        actorId: 'admin-1',
      })

      expect(res.ok).toBe(false)
      expect(res.error).toContain('course_not_found_or_unauthorized')
    })
  })

  describe('Cohort Archival', () => {
    it('archives cohort while preserving historical records', async () => {
      mockAdmin.from.mockImplementation((table: string) => {
        if (table === 'tenant_cohorts') {
          return {
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({ error: null }),
              }),
            }),
          }
        }
        return { select: vi.fn().mockReturnThis() }
      })

      const res = await archiveCohort({
        tenantId: 'tenant-1',
        cohortId: 'cohort-1',
        actorId: 'admin-1',
      })

      expect(res.ok).toBe(true)
    })
  })
})
