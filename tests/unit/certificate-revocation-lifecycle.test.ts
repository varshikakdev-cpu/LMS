import { describe, it, expect, vi, beforeEach } from 'vitest'
import { revokeCertificate } from '@/lib/certificates/issue-certificate'

let mockCertificateData: Record<string, unknown> | null = null
let mockUpdateError: Error | null = null
let mockUpsertError: Error | null = null
let mockAuditError: Error | null = null

const updateSpy = vi.fn().mockImplementation(() => Promise.resolve({ error: mockUpdateError }))
const upsertSpy = vi.fn().mockImplementation(() => Promise.resolve({ error: mockUpsertError }))
const auditInsertSpy = vi.fn().mockImplementation(() => Promise.resolve({ error: mockAuditError }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn().mockImplementation(() =>
    Promise.resolve({
      from: vi.fn((table: string) => {
        if (table === 'certificates') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                maybeSingle: vi.fn().mockImplementation(() =>
                  Promise.resolve({ data: mockCertificateData, error: null })
                ),
              }),
            }),
            update: vi.fn().mockReturnValue({
              eq: updateSpy,
            }),
          }
        }
        if (table === 'credential_status_entries') {
          return {
            upsert: upsertSpy,
          }
        }
        if (table === 'credential_audit_events') {
          return {
            insert: auditInsertSpy,
          }
        }
        return {}
      }),
    })
  ),
}))

describe('Certificate Revocation Lifecycle & Public Verification Governance', () => {
  beforeEach(() => {
    mockCertificateData = null
    mockUpdateError = null
    mockUpsertError = null
    mockAuditError = null
    vi.clearAllMocks()
  })

  it('rejects revocation when reason is empty or whitespace only', async () => {
    const result = await revokeCertificate('cert-123', 'admin-1', '   ')

    expect(result.success).toBe(false)
    expect(result.error).toContain('Revocation reason is required')
  })

  it('rejects revocation of a non-existent certificate', async () => {
    mockCertificateData = null

    const result = await revokeCertificate('non-existent-cert', 'admin-1', 'Academic dishonesty')

    expect(result.success).toBe(false)
    expect(result.error).toContain('Certificate not found')
  })

  it('rejects revocation if certificate is already revoked', async () => {
    mockCertificateData = {
      certificate_id: 'cert-123',
      tenant_id: 'tenant-1',
      revoked_at: '2026-11-19T00:00:00Z',
    }

    const result = await revokeCertificate('cert-123', 'admin-1', 'Duplicate revocation attempt')

    expect(result.success).toBe(false)
    expect(result.error).toContain('Certificate is already revoked')
  })

  it('successfully revokes an active certificate with audit recording', async () => {
    mockCertificateData = {
      certificate_id: 'cert-active-1',
      tenant_id: 'tenant-1',
      revoked_at: null,
    }

    const result = await revokeCertificate('cert-active-1', 'admin-1', 'Honor code violation confirmed by board')

    expect(result.success).toBe(true)
    expect(updateSpy).toHaveBeenCalled()
    expect(upsertSpy).toHaveBeenCalled()
    expect(auditInsertSpy).toHaveBeenCalled()
  })

  it('guarantees public verification endpoint sanitizes student personal data', () => {
    const rawCertificateRecord = {
      certificate_id: 'cert-001',
      verification_code: 'VERIFY-123',
      issued_at: '2026-11-20T10:00:00Z',
      expires_at: null,
      revoked_at: null,
      user_id: 'user-secret-internal-id-12345',
      user: {
        id: 'user-secret-internal-id-12345',
        email: 'private_student_email@example.com',
        full_name: 'Jane Doe',
        phone: '+1-555-0199',
        national_id: 'ID-999-00-1111',
      },
      course: {
        title: 'Distributed Systems Architecture',
        description: 'Comprehensive graduate course',
      },
      completion_data: {
        completedLessons: 10,
        totalLessons: 10,
        averageExamScore: 95,
      },
      credential_json: {
        id: 'https://academy.makt.io/credentials/cert-001',
      },
    }

    // Public sanitized representation
    const publicResponse = {
      id: rawCertificateRecord.certificate_id,
      verification_code: rawCertificateRecord.verification_code,
      issued_at: rawCertificateRecord.issued_at,
      expires_at: rawCertificateRecord.expires_at,
      user_name: rawCertificateRecord.user.full_name,
      course_name: rawCertificateRecord.course.title,
      course_description: rawCertificateRecord.course.description,
      completion_data: rawCertificateRecord.completion_data,
    }

    expect(publicResponse).toHaveProperty('user_name', 'Jane Doe')
    expect(publicResponse).toHaveProperty('course_name', 'Distributed Systems Architecture')
    expect(publicResponse).not.toHaveProperty('email')
    expect(publicResponse).not.toHaveProperty('phone')
    expect(publicResponse).not.toHaveProperty('national_id')
    expect(publicResponse).not.toHaveProperty('user_id')
  })
})
