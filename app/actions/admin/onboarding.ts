'use server'

import { verifyAdminAccess } from '@/lib/supabase/admin'
import { isEmailVerified, EMAIL_NOT_VERIFIED_ERROR } from '@/lib/auth/require-verified-email'
import {
  createImportJob,
  approveAndQueueImportJob,
  processImportJob,
  cancelImportJob,
  createCohort,
  getCohorts,
  addCohortMember,
  assignCohortInstructor,
  assignCourseToCohort,
  archiveCohort,
} from '@/lib/onboarding/onboarding-service'
import {
  generateCsvTemplate,
  generateResultExportCsv,
} from '@/lib/onboarding/csv-parser'
import type { ImportType, AllowedImportRole } from '@/lib/onboarding/types'
import { createAdminClient } from '@/lib/supabase/admin'
import { revalidatePath } from 'next/cache'

export async function createImportJobAction({
  importType,
  filename,
  fileSizeBytes,
  csvContent,
  defaultRole = 'student',
  targetCohortId,
}: {
  importType: ImportType
  filename: string
  fileSizeBytes: number
  csvContent: string
  defaultRole?: AllowedImportRole
  targetCohortId?: string
}) {
  let userId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    userId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  if (!(await isEmailVerified())) {
    return { ok: false, error: EMAIL_NOT_VERIFIED_ERROR }
  }

  const result = await createImportJob({
    tenantId,
    actorId: userId,
    importType,
    filename,
    fileSizeBytes,
    csvContent,
    defaultRole,
    targetCohortId,
  })

  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function approveAndQueueImportJobAction({ jobId }: { jobId: string }) {
  let userId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    userId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  if (!(await isEmailVerified())) {
    return { ok: false, error: EMAIL_NOT_VERIFIED_ERROR }
  }

  const result = await approveAndQueueImportJob({ jobId, tenantId, actorId: userId })
  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function processImportJobAction({
  jobId,
  sendEmails = false,
}: {
  jobId: string
  sendEmails?: boolean
}) {
  let userId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    userId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  if (!(await isEmailVerified())) {
    return { ok: false, error: EMAIL_NOT_VERIFIED_ERROR }
  }

  try {
    const result = await processImportJob({ jobId, tenantId, actorId: userId, sendEmails })
    revalidatePath('/dashboard/admin/onboarding')
    revalidatePath('/dashboard/admin/users')
    return { ok: true, result }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Execution failed'
    return { ok: false, error: msg }
  }
}

export async function cancelImportJobAction({ jobId }: { jobId: string }) {
  let userId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    userId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const result = await cancelImportJob({ jobId, tenantId, actorId: userId })
  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function getCohortsAction() {
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized', cohorts: [] }
  }

  const cohorts = await getCohorts(tenantId)
  return { ok: true, cohorts }
}

export async function createCohortAction({
  name,
  code,
  academicPeriod,
  description,
}: {
  name: string
  code: string
  academicPeriod?: string
  description?: string
}) {
  let userId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    userId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const result = await createCohort({
    tenantId,
    actorId: userId,
    name,
    code,
    academicPeriod,
    description,
  })

  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function addCohortMemberAction({
  cohortId,
  userId: targetUserId,
  studentIdentifier,
}: {
  cohortId: string
  userId: string
  studentIdentifier?: string
}) {
  let adminUserId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    adminUserId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const result = await addCohortMember({
    tenantId,
    cohortId,
    userId: targetUserId,
    studentIdentifier,
    actorId: adminUserId,
  })

  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function assignCohortInstructorAction({
  cohortId,
  instructorId,
}: {
  cohortId: string
  instructorId: string
}) {
  let adminUserId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    adminUserId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const result = await assignCohortInstructor({
    tenantId,
    cohortId,
    instructorId,
    actorId: adminUserId,
  })

  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function assignCourseToCohortAction({
  cohortId,
  courseId,
}: {
  cohortId: string
  courseId: number
}) {
  let adminUserId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    adminUserId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const result = await assignCourseToCohort({
    tenantId,
    cohortId,
    courseId,
    actorId: adminUserId,
  })

  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function archiveCohortAction({ cohortId }: { cohortId: string }) {
  let adminUserId: string
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    adminUserId = verified.userId
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized' }
  }

  const result = await archiveCohort({ tenantId, cohortId, actorId: adminUserId })
  if (result.ok) {
    revalidatePath('/dashboard/admin/onboarding')
  }
  return result
}

export async function downloadCsvTemplateAction({ importType }: { importType: ImportType }) {
  try {
    await verifyAdminAccess()
  } catch {
    return { ok: false, error: 'Unauthorized', template: '' }
  }

  const template = generateCsvTemplate(importType)
  return { ok: true, template }
}

export async function exportJobResultsCsvAction({ jobId }: { jobId: string }) {
  let tenantId: string
  try {
    const verified = await verifyAdminAccess()
    tenantId = verified.tenantId
  } catch {
    return { ok: false, error: 'Unauthorized', csv: '' }
  }

  const admin = createAdminClient()
  const { data: rows } = await admin
    .from('institutional_import_rows')
    .select('*')
    .eq('job_id', jobId)
    .eq('tenant_id', tenantId)
    .order('row_number', { ascending: true })

  if (!rows || rows.length === 0) {
    return { ok: false, error: 'No rows found for this job', csv: '' }
  }

  const csv = generateResultExportCsv(
    rows.map((r: any) => ({
      rowNumber: r.row_number,
      email: r.normalized_email,
      fullName: r.full_name,
      role: r.resolved_role,
      studentIdentifier: r.student_identifier,
      validationStatus: r.validation_status,
      processingStatus: r.processing_status,
      errorMessage: r.error_message,
    }))
  )

  return { ok: true, csv }
}
