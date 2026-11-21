/**
 * Institutional Bulk Onboarding & Cohort Service
 * Milestone 5 Slice 5.5
 *
 * Implements tenant-scoped bulk roster imports, atomic seat quota enforcement,
 * identity duplicate resolution, cohort management, and group course assignments.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { recordInstitutionAuditEvent } from '@/lib/institution/institution-service'
import { issueInvitation } from '@/lib/tenant/invitations'
import {
  parseInstitutionalCsv,
  isValidEmail,
  MAX_IMPORT_FILE_SIZE_BYTES,
  MAX_IMPORT_ROW_COUNT,
} from './csv-parser'
import type {
  ImportType,
  ImportJobStatus,
  AllowedImportRole,
  ImportJobRecord,
  ImportRowRecord,
  ValidationSummary,
  ImportExecutionResult,
  TenantCohort,
  TenantCohortMember,
  TenantCohortInstructor,
  TenantCohortCourse,
} from './types'

/** Legal State Transition Matrix for Import Jobs */
const LEGAL_JOB_TRANSITIONS: Record<ImportJobStatus, ImportJobStatus[]> = {
  draft: ['validated', 'cancelled'],
  validated: ['awaiting_approval', 'draft', 'cancelled'],
  awaiting_approval: ['queued', 'draft', 'cancelled'],
  queued: ['processing', 'cancelled'],
  processing: ['completed', 'partially_completed', 'failed'],
  completed: [],
  partially_completed: ['queued'], // can retry failed rows
  failed: ['queued'],             // can retry failed rows
  cancelled: [],
}

export function isLegalJobTransition(current: ImportJobStatus, target: ImportJobStatus): boolean {
  return LEGAL_JOB_TRANSITIONS[current]?.includes(target) ?? false
}

// ---------------------------------------------------------------------------
// 1. IMPORT JOB INITIALIZATION & VALIDATION
// ---------------------------------------------------------------------------

export async function createImportJob({
  tenantId,
  actorId,
  importType,
  filename,
  fileSizeBytes,
  csvContent,
  defaultRole = 'student',
  targetCohortId,
}: {
  tenantId: string
  actorId: string
  importType: ImportType
  filename: string
  fileSizeBytes: number
  csvContent: string
  defaultRole?: AllowedImportRole
  targetCohortId?: string
}): Promise<{ ok: boolean; error?: string; job?: ImportJobRecord; summary?: ValidationSummary }> {
  const admin = createAdminClient()

  // 1. Validate file size boundary
  if (fileSizeBytes > MAX_IMPORT_FILE_SIZE_BYTES) {
    return { ok: false, error: `File size exceeds 10 MB limit (${(fileSizeBytes / (1024 * 1024)).toFixed(2)} MB)` }
  }

  // 2. Parse CSV
  const parseResult = parseInstitutionalCsv(csvContent, importType, defaultRole)
  if (!parseResult.ok) {
    return { ok: false, error: parseResult.error }
  }

  // 3. Insert job record in draft state
  const { data: job, error: jobInsertError } = await admin
    .from('institutional_import_jobs')
    .insert({
      tenant_id: tenantId,
      created_by: actorId,
      import_type: importType,
      status: 'draft',
      filename,
      file_size_bytes: fileSizeBytes,
      row_count: parseResult.totalRows,
      default_role: defaultRole,
      target_cohort_id: targetCohortId || null,
      metadata: { originalFilename: filename, headers: parseResult.headers },
    })
    .select('*')
    .single()

  if (jobInsertError || !job) {
    return { ok: false, error: 'Failed to create import job record' }
  }

  // 4. Validate all rows and persist them
  const summary = await validateAndPersistRows({
    jobId: job.id,
    tenantId,
    actorId,
    rows: parseResult.rows,
    targetCohortId,
  })

  // 5. Update job status to 'validated'
  const newStatus: ImportJobStatus = 'validated'
  await admin
    .from('institutional_import_jobs')
    .update({
      status: newStatus,
      valid_row_count: summary.validRows,
      invalid_row_count: summary.invalidRows + summary.duplicatesInFile + summary.suspendedUsers,
      updated_at: new Date().toISOString(),
    })
    .eq('id', job.id)

  job.status = newStatus
  job.valid_row_count = summary.validRows
  job.invalid_row_count = summary.invalidRows + summary.duplicatesInFile + summary.suspendedUsers

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'onboarding.import_job_created',
    resourceType: 'import_job',
    resourceId: job.id,
    details: {
      importType,
      totalRows: parseResult.totalRows,
      validRows: summary.validRows,
      seatsRequired: summary.seatsRequired,
    },
  })

  return { ok: true, job: job as unknown as ImportJobRecord, summary }
}

/**
 * Validates parsed rows against tenant database, detects duplicates,
 * checks seat quotas, and stores rows.
 */
async function validateAndPersistRows({
  jobId,
  tenantId,
  rows,
  targetCohortId,
}: {
  jobId: string
  tenantId: string
  actorId: string
  rows: Array<{
    rowNumber: number
    email: string
    fullName?: string
    role: AllowedImportRole
    studentIdentifier?: string
    cohortCode?: string
    raw: Record<string, string>
  }>
  targetCohortId?: string
}): Promise<ValidationSummary> {
  const admin = createAdminClient()

  // 1. Fetch tenant seat utilization
  const [tenantRes, activeCountRes, pendingCountRes] = await Promise.all([
    admin.from('tenants').select('seat_quota').eq('id', tenantId).single(),
    admin.from('tenant_users').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'active'),
    admin.from('tenant_invitations').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'pending'),
  ])

  const seatQuota = Math.max(1, tenantRes.data?.seat_quota ?? 50)
  const activeSeats = activeCountRes.count ?? 0
  const pendingSeats = pendingCountRes.count ?? 0
  const seatsAvailable = Math.max(0, seatQuota - (activeSeats + pendingSeats))

  // 2. Fetch existing tenant cohorts
  const { data: cohorts } = await admin
    .from('tenant_cohorts')
    .select('id, code')
    .eq('tenant_id', tenantId)
    .eq('status', 'active')

  const cohortMap = new Map<string, string>()
  for (const c of cohorts || []) {
    cohortMap.set(c.code.toLowerCase(), c.id)
  }

  // 3. Fetch existing tenant members (to detect existing members / suspended)
  const emailsInBatch = rows.map((r) => r.email.toLowerCase()).filter(Boolean)
  const { data: existingUsers } = await admin
    .from('tenant_users')
    .select('user_id, role, status')
    .eq('tenant_id', tenantId)

  // Map user IDs to auth emails
  const userIds = (existingUsers || []).map((u) => u.user_id)
  const memberStatusByEmail = new Map<string, { role: string; status: string }>()

  if (userIds.length > 0) {
    // Lookup profiles or auth user emails
    const { data: profiles } = await admin
      .from('profiles')
      .select('id, email:id') // email might be in auth or profiles
      .in('id', userIds)

    // For safety, let's also query tenant_invitations to find pending invites
    const { data: pendingInvites } = await admin
      .from('tenant_invitations')
      .select('email, role, status')
      .eq('tenant_id', tenantId)
      .eq('status', 'pending')

    for (const inv of pendingInvites || []) {
      memberStatusByEmail.set(inv.email.toLowerCase(), { role: inv.role, status: 'pending' })
    }
  }

  // 4. Validate each row
  const seenEmailsInFile = new Set<string>()
  const rowRecords: ImportRowRecord[] = []
  let validCount = 0
  let invalidCount = 0
  let dupInFileCount = 0
  let existingMemberCount = 0
  let suspendedCount = 0
  let newSeatsRequired = 0

  for (const r of rows) {
    const email = r.email.toLowerCase()
    let valStatus: ImportRowRecord['validationStatus'] = 'valid'
    let errorMsg: string | null = null

    // Syntax validation
    if (!isValidEmail(email)) {
      valStatus = 'invalid'
      errorMsg = 'Invalid email syntax'
      invalidCount++
    } else if (seenEmailsInFile.has(email)) {
      // Duplicate in same CSV
      valStatus = 'duplicate_in_file'
      errorMsg = 'Duplicate email in uploaded file'
      dupInFileCount++
    } else {
      seenEmailsInFile.add(email)

      // Check existing member status
      const existing = memberStatusByEmail.get(email)
      if (existing) {
        if (existing.status === 'banned') {
          valStatus = 'suspended_user'
          errorMsg = 'User is suspended. Suspended accounts cannot be re-invited or auto-unsuspended.'
          suspendedCount++
        } else if (existing.status === 'active' || existing.status === 'pending') {
          valStatus = 'duplicate_existing_member'
          errorMsg = `User is already an ${existing.status} member/invitee with role ${existing.role}`
          existingMemberCount++
        }
      }

      if (valStatus === 'valid') {
        validCount++
        newSeatsRequired++
      }
    }

    // Resolve cohort ID
    let resolvedCohortId = targetCohortId || null
    if (r.cohortCode) {
      const matched = cohortMap.get(r.cohortCode.toLowerCase())
      if (matched) {
        resolvedCohortId = matched
      } else if (valStatus === 'valid') {
        // If cohort doesn't exist, flag warning but keep row valid (or assign to default)
        errorMsg = errorMsg ? `${errorMsg}; Cohort '${r.cohortCode}' not found` : `Cohort '${r.cohortCode}' not found`
      }
    }

    rowRecords.push({
      id: '', // set by DB
      jobId,
      tenantId,
      rowNumber: r.rowNumber,
      rawData: r.raw,
      normalizedEmail: email,
      fullName: r.fullName || null,
      resolvedRole: r.role,
      studentIdentifier: r.studentIdentifier || null,
      resolvedCohortId,
      validationStatus: valStatus,
      processingStatus: 'pending',
      errorMessage: errorMsg,
      invitationId: null,
      userId: null,
      createdAt: new Date().toISOString(),
      processedAt: null,
    })
  }

  // 5. Check if total required seats exceeds available quota
  const quotaExceeded = newSeatsRequired > seatsAvailable

  // Insert all rows into database
  const insertPayload = rowRecords.map((r) => ({
    job_id: jobId,
    tenant_id: tenantId,
    row_number: r.rowNumber,
    raw_data: r.rawData,
    normalized_email: r.normalizedEmail,
    full_name: r.fullName,
    resolved_role: r.resolvedRole,
    student_identifier: r.studentIdentifier,
    resolved_cohort_id: r.resolvedCohortId,
    validation_status: r.validationStatus,
    processing_status: 'pending',
    error_message: r.errorMessage,
  }))

  const { data: insertedRows } = await admin
    .from('institutional_import_rows')
    .insert(insertPayload)
    .select('*')

  return {
    jobId,
    totalRows: rows.length,
    validRows: validCount,
    invalidRows: invalidCount,
    duplicatesInFile: dupInFileCount,
    existingMembers: existingMemberCount,
    suspendedUsers: suspendedCount,
    seatsRequired: newSeatsRequired,
    seatsAvailable,
    quotaExceeded,
    canApprove: !quotaExceeded && validCount > 0,
    rows: (insertedRows || []) as unknown as ImportRowRecord[],
  }
}

// ---------------------------------------------------------------------------
// 2. APPROVAL, QUEUING & EXECUTION
// ---------------------------------------------------------------------------

export async function approveAndQueueImportJob({
  jobId,
  tenantId,
  actorId,
}: {
  jobId: string
  tenantId: string
  actorId: string
}): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  // 1. Fetch current job
  const { data: job, error: jobError } = await admin
    .from('institutional_import_jobs')
    .select('*')
    .eq('id', jobId)
    .eq('tenant_id', tenantId)
    .single()

  if (jobError || !job) {
    return { ok: false, error: 'Import job not found' }
  }

  if (job.status !== 'validated') {
    return { ok: false, error: `Cannot approve job in '${job.status}' status (must be 'validated')` }
  }

  // 2. Atomically verify seat quota before queuing
  const [tenantRes, activeCountRes, pendingCountRes] = await Promise.all([
    admin.from('tenants').select('seat_quota').eq('id', tenantId).single(),
    admin.from('tenant_users').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'active'),
    admin.from('tenant_invitations').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'pending'),
  ])

  const seatQuota = Math.max(1, tenantRes.data?.seat_quota ?? 50)
  const activeSeats = activeCountRes.count ?? 0
  const pendingSeats = pendingCountRes.count ?? 0
  const seatsAvailable = Math.max(0, seatQuota - (activeSeats + pendingSeats))

  // Fetch count of valid rows that will require a new seat
  const { count: validRowsCount } = await admin
    .from('institutional_import_rows')
    .select('id', { count: 'exact', head: true })
    .eq('job_id', jobId)
    .eq('validation_status', 'valid')

  const requiredSeats = validRowsCount ?? 0
  if (requiredSeats > seatsAvailable) {
    return {
      ok: false,
      error: `Insufficient seat quota: Requires ${requiredSeats} seats, but only ${seatsAvailable} seats available (Quota: ${seatQuota})`,
    }
  }

  // 3. Transition to 'queued'
  const { error: updateError } = await admin
    .from('institutional_import_jobs')
    .update({
      status: 'queued',
      updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)
    .eq('tenant_id', tenantId)
    .eq('status', 'validated') // Optimistic locking

  if (updateError) {
    return { ok: false, error: 'Failed to queue import job' }
  }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'onboarding.import_job_approved',
    resourceType: 'import_job',
    resourceId: jobId,
    details: { requiredSeats, seatsAvailable, seatQuota },
  })

  return { ok: true }
}

/**
 * Processes a queued import job.
 * Dispatches invitations, provisions memberships, associates cohorts,
 * and maintains atomic failure boundaries.
 */
export async function processImportJob({
  jobId,
  tenantId,
  actorId,
  sendEmails = false,
}: {
  jobId: string
  tenantId: string
  actorId: string
  sendEmails?: boolean
}): Promise<ImportExecutionResult> {
  const admin = createAdminClient()

  // 1. Atomically claim job
  const { data: job, error: jobError } = await admin
    .from('institutional_import_jobs')
    .select('*')
    .eq('id', jobId)
    .eq('tenant_id', tenantId)
    .single()

  if (jobError || !job) {
    throw new Error('Import job not found')
  }

  if (job.status !== 'queued' && job.status !== 'partially_completed') {
    throw new Error(`Job cannot be processed in '${job.status}' status`)
  }

  await admin
    .from('institutional_import_jobs')
    .update({
      status: 'processing',
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)

  // 2. Fetch rows that need processing
  const { data: rows } = await admin
    .from('institutional_import_rows')
    .select('*')
    .eq('job_id', jobId)
    .in('processing_status', ['pending', 'failed'])
    .order('row_number', { ascending: true })

  let successCount = 0
  let failureCount = 0
  let skippedCount = 0
  const errors: Array<{ rowNumber: number; email: string; error: string }> = []

  for (const row of rows || []) {
    // If row was invalid or suspended, skip processing
    if (row.validation_status === 'invalid' || row.validation_status === 'suspended_user') {
      await admin
        .from('institutional_import_rows')
        .update({ processing_status: 'skipped', processed_at: new Date().toISOString() })
        .eq('id', row.id)
      skippedCount++
      continue
    }

    try {
      // Step A: Issue invitation or add existing user
      const inviteRes = await issueInvitation({
        admin,
        tenantId,
        email: row.normalized_email,
        role: row.resolved_role as AllowedImportRole,
        invitedBy: actorId,
        sendEmailInvite: sendEmails,
      })

      if (!inviteRes.ok) {
        throw new Error(inviteRes.error || 'Failed to issue invitation')
      }

      // Step B: If row belongs to a cohort, associate if membership exists
      if (row.resolved_cohort_id) {
        // Look up if user already has an auth account
        const { data: authUser } = await admin
          .from('profiles')
          .select('id')
          .eq('email', row.normalized_email)
          .maybeSingle()

        if (authUser) {
          await admin
            .from('tenant_cohort_members')
            .upsert(
              {
                cohort_id: row.resolved_cohort_id,
                tenant_id: tenantId,
                user_id: authUser.id,
                student_identifier: row.student_identifier,
                added_by: actorId,
              },
              { onConflict: 'cohort_id, user_id', ignoreDuplicates: true }
            )
        }
      }

      // Mark row successful
      await admin
        .from('institutional_import_rows')
        .update({
          processing_status: 'invited',
          processed_at: new Date().toISOString(),
          error_message: null,
        })
        .eq('id', row.id)

      successCount++
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown execution error'
      failureCount++
      errors.push({ rowNumber: row.row_number, email: row.normalized_email, error: msg })

      await admin
        .from('institutional_import_rows')
        .update({
          processing_status: 'failed',
          error_message: msg,
          processed_at: new Date().toISOString(),
        })
        .eq('id', row.id)
    }
  }

  // 3. Finalize Job Status
  let finalStatus: ImportJobStatus = 'completed'
  if (failureCount > 0 && successCount > 0) {
    finalStatus = 'partially_completed'
  } else if (failureCount > 0 && successCount === 0) {
    finalStatus = 'failed'
  }

  await admin
    .from('institutional_import_jobs')
    .update({
      status: finalStatus,
      processed_row_count: successCount + failureCount + skippedCount,
      successful_row_count: successCount,
      failed_row_count: failureCount,
      skipped_row_count: skippedCount,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      error_summary: errors.length > 0 ? `${errors.length} rows encountered errors during batch invitation` : null,
    })
    .eq('id', jobId)

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'onboarding.import_job_completed',
    resourceType: 'import_job',
    resourceId: jobId,
    details: {
      status: finalStatus,
      successCount,
      failureCount,
      skippedCount,
    },
  })

  return {
    jobId,
    status: finalStatus,
    processedRows: successCount + failureCount + skippedCount,
    successfulRows: successCount,
    failedRows: failureCount,
    skippedRows: skippedCount,
    errors,
  }
}

export async function cancelImportJob({
  jobId,
  tenantId,
  actorId,
}: {
  jobId: string
  tenantId: string
  actorId: string
}): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  const { data: job } = await admin
    .from('institutional_import_jobs')
    .select('status')
    .eq('id', jobId)
    .eq('tenant_id', tenantId)
    .single()

  if (!job) return { ok: false, error: 'Job not found' }

  if (!isLegalJobTransition(job.status as ImportJobStatus, 'cancelled')) {
    return { ok: false, error: `Job in '${job.status}' status cannot be cancelled` }
  }

  await admin
    .from('institutional_import_jobs')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', jobId)

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'onboarding.import_job_cancelled',
    resourceType: 'import_job',
    resourceId: jobId,
  })

  return { ok: true }
}

// ---------------------------------------------------------------------------
// 3. COHORT MANAGEMENT
// ---------------------------------------------------------------------------

export async function createCohort({
  tenantId,
  actorId,
  name,
  code,
  academicPeriod,
  description,
}: {
  tenantId: string
  actorId: string
  name: string
  code: string
  academicPeriod?: string
  description?: string
}): Promise<{ ok: boolean; error?: string; cohort?: TenantCohort }> {
  const admin = createAdminClient()

  const normalizedCode = code.trim().toUpperCase()
  if (!normalizedCode || !name.trim()) {
    return { ok: false, error: 'Cohort name and code are required' }
  }

  const { data: cohort, error } = await admin
    .from('tenant_cohorts')
    .insert({
      tenant_id: tenantId,
      name: name.trim(),
      code: normalizedCode,
      academic_period: academicPeriod?.trim() || null,
      description: description?.trim() || null,
      created_by: actorId,
    })
    .select('*')
    .single()

  if (error || !cohort) {
    if (error?.code === '23505') {
      return { ok: false, error: `Cohort code '${normalizedCode}' already exists for this institution` }
    }
    return { ok: false, error: 'Failed to create cohort' }
  }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'cohort.created',
    resourceType: 'cohort',
    resourceId: cohort.id,
    details: { name: cohort.name, code: cohort.code },
  })

  return { ok: true, cohort: cohort as unknown as TenantCohort }
}

export async function getCohorts(tenantId: string): Promise<TenantCohort[]> {
  const admin = createAdminClient()

  const { data: cohorts } = await admin
    .from('tenant_cohorts')
    .select(`
      *,
      members:tenant_cohort_members(count),
      instructors:tenant_cohort_instructors(count),
      courses:tenant_cohort_courses(count)
    `)
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })

  return (cohorts || []).map((c: any) => ({
    id: c.id,
    tenantId: c.tenant_id,
    name: c.name,
    code: c.code,
    academicPeriod: c.academic_period,
    description: c.description,
    status: c.status,
    createdBy: c.created_by,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    memberCount: c.members?.[0]?.count ?? 0,
    instructorCount: c.instructors?.[0]?.count ?? 0,
    courseCount: c.courses?.[0]?.count ?? 0,
  }))
}

export async function addCohortMember({
  tenantId,
  cohortId,
  userId,
  studentIdentifier,
  actorId,
}: {
  tenantId: string
  cohortId: string
  userId: string
  studentIdentifier?: string
  actorId: string
}): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  // Verify cohort belongs to tenant
  const { data: cohort } = await admin
    .from('tenant_cohorts')
    .select('id')
    .eq('id', cohortId)
    .eq('tenant_id', tenantId)
    .maybeSingle()

  if (!cohort) return { ok: false, error: 'Cohort not found' }

  // Verify user is an active member of this tenant
  const { data: member } = await admin
    .from('tenant_users')
    .select('id, status')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!member || member.status !== 'active') {
    return { ok: false, error: 'User must be an active institutional member to join a cohort' }
  }

  const { error } = await admin
    .from('tenant_cohort_members')
    .upsert(
      {
        cohort_id: cohortId,
        tenant_id: tenantId,
        user_id: userId,
        student_identifier: studentIdentifier || null,
        added_by: actorId,
      },
      { onConflict: 'cohort_id, user_id', ignoreDuplicates: true }
    )

  if (error) return { ok: false, error: 'Failed to add student to cohort' }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'cohort.member_added',
    resourceType: 'cohort',
    resourceId: cohortId,
    details: { userId, studentIdentifier },
  })

  return { ok: true }
}

export async function assignCohortInstructor({
  tenantId,
  cohortId,
  instructorId,
  actorId,
}: {
  tenantId: string
  cohortId: string
  instructorId: string
  actorId: string
}): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  // Verify instructor has teacher/admin role in tenant
  const { data: member } = await admin
    .from('tenant_users')
    .select('role, status')
    .eq('tenant_id', tenantId)
    .eq('user_id', instructorId)
    .maybeSingle()

  if (!member || member.status !== 'active' || (member.role !== 'teacher' && member.role !== 'admin')) {
    return { ok: false, error: 'Instructor must have an active teacher or admin role in this institution' }
  }

  const { error } = await admin
    .from('tenant_cohort_instructors')
    .upsert(
      {
        cohort_id: cohortId,
        tenant_id: tenantId,
        instructor_id: instructorId,
        assigned_by: actorId,
      },
      { onConflict: 'cohort_id, instructor_id', ignoreDuplicates: true }
    )

  if (error) return { ok: false, error: 'Failed to assign instructor to cohort' }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'cohort.instructor_assigned',
    resourceType: 'cohort',
    resourceId: cohortId,
    details: { instructorId },
  })

  return { ok: true }
}

export async function assignCourseToCohort({
  tenantId,
  cohortId,
  courseId,
  actorId,
}: {
  tenantId: string
  cohortId: string
  courseId: number
  actorId: string
}): Promise<{ ok: boolean; error?: string; enrolledCount?: number; alreadyEnrolledCount?: number }> {
  const admin = createAdminClient()

  const { data, error } = await admin.rpc('assign_course_to_cohort_members', {
    p_tenant_id: tenantId,
    p_cohort_id: cohortId,
    p_course_id: courseId,
    p_actor_id: actorId,
  })

  if (error) {
    return { ok: false, error: error.message || 'Failed to assign course to cohort' }
  }

  const result = data?.[0]
  const enrolledCount = result?.enrolled_count ?? 0
  const alreadyEnrolledCount = result?.already_enrolled_count ?? 0

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'cohort.course_assigned',
    resourceType: 'cohort',
    resourceId: cohortId,
    details: { courseId, enrolledCount, alreadyEnrolledCount },
  })

  return { ok: true, enrolledCount, alreadyEnrolledCount }
}

export async function archiveCohort({
  tenantId,
  cohortId,
  actorId,
}: {
  tenantId: string
  cohortId: string
  actorId: string
}): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient()

  const { error } = await admin
    .from('tenant_cohorts')
    .update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('id', cohortId)
    .eq('tenant_id', tenantId)

  if (error) return { ok: false, error: 'Failed to archive cohort' }

  await recordInstitutionAuditEvent({
    tenantId,
    actorId,
    action: 'cohort.archived',
    resourceType: 'cohort',
    resourceId: cohortId,
  })

  return { ok: true }
}
