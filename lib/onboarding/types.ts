/**
 * Institutional Bulk Onboarding & Cohort Types
 * Milestone 5 Slice 5.5
 */

export type ImportType = 'learner' | 'staff'

export type ImportJobStatus =
  | 'draft'
  | 'validated'
  | 'awaiting_approval'
  | 'queued'
  | 'processing'
  | 'completed'
  | 'partially_completed'
  | 'failed'
  | 'cancelled'

export type ImportRowValidationStatus =
  | 'pending'
  | 'valid'
  | 'invalid'
  | 'duplicate_in_file'
  | 'duplicate_existing_member'
  | 'quota_exceeded'
  | 'suspended_user'

export type ImportRowProcessingStatus =
  | 'pending'
  | 'invited'
  | 'enrolled'
  | 'skipped'
  | 'failed'

export type AllowedImportRole = 'student' | 'teacher' | 'admin'

export interface ParsedCsvRow {
  rowNumber: number
  email: string
  fullName?: string
  role: AllowedImportRole
  studentIdentifier?: string
  cohortCode?: string
  raw: Record<string, string>
}

export interface ImportRowRecord {
  id: string
  jobId: string
  tenantId: string
  rowNumber: number
  rawData: Record<string, string>
  normalizedEmail: string
  fullName: string | null
  resolvedRole: AllowedImportRole
  studentIdentifier: string | null
  resolvedCohortId: string | null
  validationStatus: ImportRowValidationStatus
  processingStatus: ImportRowProcessingStatus
  errorMessage: string | null
  invitationId: string | null
  userId: string | null
  createdAt: string
  processedAt: string | null
}

export interface ImportJobRecord {
  id: string
  tenantId: string
  createdBy: string
  importType: ImportType
  status: ImportJobStatus
  filename: string
  fileSizeBytes: number
  rowCount: number
  validRowCount: number
  invalidRowCount: number
  processedRowCount: number
  successfulRowCount: number
  failedRowCount: number
  skippedRowCount: number
  defaultRole: AllowedImportRole
  targetCohortId: string | null
  errorSummary: string | null
  metadata: Record<string, unknown>
  createdAt: string
  updatedAt: string
  startedAt: string | null
  completedAt: string | null
}

export interface TenantCohort {
  id: string
  tenantId: string
  name: string
  code: string
  academicPeriod: string | null
  description: string | null
  status: 'active' | 'archived'
  createdBy: string
  createdAt: string
  updatedAt: string
  memberCount?: number
  instructorCount?: number
  courseCount?: number
}

export interface TenantCohortMember {
  id: string
  cohortId: string
  tenantId: string
  userId: string
  studentIdentifier: string | null
  addedBy: string | null
  joinedAt: string
  profile?: {
    fullName: string | null
    email: string | null
  }
}

export interface TenantCohortInstructor {
  id: string
  cohortId: string
  tenantId: string
  instructorId: string
  assignedBy: string | null
  assignedAt: string
  profile?: {
    fullName: string | null
    email: string | null
  }
}

export interface TenantCohortCourse {
  id: string
  cohortId: string
  tenantId: string
  courseId: number
  assignedBy: string
  assignedAt: string
  course?: {
    title: string
    slug: string
  }
}

export interface ValidationSummary {
  jobId: string
  totalRows: number
  validRows: number
  invalidRows: number
  duplicatesInFile: number
  existingMembers: number
  suspendedUsers: number
  seatsRequired: number
  seatsAvailable: number
  quotaExceeded: boolean
  canApprove: boolean
  rows: ImportRowRecord[]
}

export interface ImportExecutionResult {
  jobId: string
  status: ImportJobStatus
  processedRows: number
  successfulRows: number
  failedRows: number
  skippedRows: number
  errors: Array<{ rowNumber: number; email: string; error: string }>
}
