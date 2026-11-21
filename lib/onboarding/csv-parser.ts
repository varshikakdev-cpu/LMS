/**
 * Institutional CSV Parser & Sanitizer
 * Milestone 5 Slice 5.5
 *
 * Implements bounded parsing, leading-zero identifier preservation,
 * and formula injection defense (CSV Injection / DDE).
 */

import type { AllowedImportRole, ParsedCsvRow, ImportType } from './types'

export const MAX_IMPORT_FILE_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_IMPORT_ROW_COUNT = 1000

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/

const DANGEROUS_FORMULA_CHARS = ['=', '+', '-', '@', '\t', '\r']

/**
 * Sanitizes a cell value to prevent CSV Formula Injection (CWE-1236).
 * Prepends a single quote if the value starts with dangerous characters.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = String(value)
  if (!str) return ''

  // If first character is an active formula trigger, neutralize with leading single quote
  const firstChar = str.charAt(0)
  if (DANGEROUS_FORMULA_CHARS.includes(firstChar)) {
    return `'${str}`
  }
  return str
}

/**
 * Strips enclosing quotes and trims whitespace from a parsed token.
 */
function cleanToken(token: string): string {
  let val = token.trim()
  if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
    val = val.slice(1, -1).replace(/""/g, '"').trim()
  }
  return val
}

/**
 * Robust CSV Line Splitter adhering to RFC 4180
 */
export function parseCsvLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++ // Skip escaped quote
      } else {
        inQuotes = !inQuotes
      }
    } else if (char === ',' && !inQuotes) {
      result.push(cleanToken(current))
      current = ''
    } else {
      current += char
    }
  }
  result.push(cleanToken(current))
  return result
}

export interface CsvParseResult {
  ok: boolean
  error?: string
  rows: ParsedCsvRow[]
  headers: string[]
  totalRows: number
}

/**
 * Parses raw CSV text into validated structured rows.
 */
export function parseInstitutionalCsv(
  csvContent: string,
  importType: ImportType,
  defaultRole: AllowedImportRole = 'student'
): CsvParseResult {
  if (!csvContent || !csvContent.trim()) {
    return { ok: false, error: 'CSV file is empty', rows: [], headers: [], totalRows: 0 }
  }

  // Strip optional UTF-8 BOM
  let content = csvContent
  if (content.charCodeAt(0) === 0xfeff) {
    content = content.slice(1)
  }

  // Normalize line breaks
  const rawLines = content.split(/\r\n|\n|\r/).filter((l) => l.trim().length > 0)
  if (rawLines.length < 2) {
    return { ok: false, error: 'CSV must contain a header row and at least one data row', rows: [], headers: [], totalRows: 0 }
  }

  if (rawLines.length - 1 > MAX_IMPORT_ROW_COUNT) {
    return {
      ok: false,
      error: `CSV exceeds maximum limit of ${MAX_IMPORT_ROW_COUNT} rows (found ${rawLines.length - 1} rows)`,
      rows: [],
      headers: [],
      totalRows: rawLines.length - 1,
    }
  }

  const headerLine = rawLines[0]
  const rawHeaders = parseCsvLine(headerLine)
  const normalizedHeaders = rawHeaders.map((h) => h.toLowerCase().replace(/[\s_-]+/g, ''))

  // Check required email header
  const emailColIdx = normalizedHeaders.findIndex((h) => h === 'email' || h === 'emailaddress')
  if (emailColIdx === -1) {
    return { ok: false, error: "CSV missing required column 'email'", rows: [], headers: rawHeaders, totalRows: 0 }
  }

  // Optional column indexes
  const nameColIdx = normalizedHeaders.findIndex((h) => h === 'fullname' || h === 'name' || h === 'studentname')
  const roleColIdx = normalizedHeaders.findIndex((h) => h === 'role' || h === 'userrole')
  const cohortColIdx = normalizedHeaders.findIndex((h) => h === 'cohort' || h === 'cohortcode' || h === 'group')
  const idColIdx = normalizedHeaders.findIndex((h) => h === 'studentid' || h === 'identifier' || h === 'id')

  const parsedRows: ParsedCsvRow[] = []

  for (let i = 1; i < rawLines.length; i++) {
    const rowTokens = parseCsvLine(rawLines[i])
    // Skip empty lines
    if (rowTokens.length === 1 && !rowTokens[0]) continue

    const rawRecord: Record<string, string> = {}
    rawHeaders.forEach((hdr, idx) => {
      rawRecord[hdr] = rowTokens[idx] ?? ''
    })

    const rawEmail = rowTokens[emailColIdx] ?? ''
    const email = rawEmail.trim().toLowerCase()

    const rawFullName = nameColIdx !== -1 ? (rowTokens[nameColIdx] ?? '').trim() : undefined
    const rawRole = roleColIdx !== -1 ? (rowTokens[roleColIdx] ?? '').trim().toLowerCase() : ''
    const rawCohortCode = cohortColIdx !== -1 ? (rowTokens[cohortColIdx] ?? '').trim() : undefined
    // Explicitly preserve leading zeros for identifier (do not parse as integer)
    const rawStudentId = idColIdx !== -1 ? (rowTokens[idColIdx] ?? '').trim() : undefined

    let resolvedRole: AllowedImportRole = defaultRole
    if (rawRole) {
      if (rawRole === 'admin' || rawRole === 'administrator') {
        resolvedRole = 'admin'
      } else if (rawRole === 'teacher' || rawRole === 'instructor') {
        resolvedRole = 'teacher'
      } else if (rawRole === 'student' || rawRole === 'learner') {
        resolvedRole = 'student'
      }
    }

    parsedRows.push({
      rowNumber: i,
      email,
      fullName: rawFullName || undefined,
      role: resolvedRole,
      studentIdentifier: rawStudentId || undefined,
      cohortCode: rawCohortCode || undefined,
      raw: rawRecord,
    })
  }

  return {
    ok: true,
    rows: parsedRows,
    headers: rawHeaders,
    totalRows: parsedRows.length,
  }
}

/**
 * Validates email format syntax.
 */
export function isValidEmail(email: string): boolean {
  if (!email || email.length > 254) return false
  return EMAIL_REGEX.test(email)
}

/**
 * Generates an approved CSV template for download.
 */
export function generateCsvTemplate(importType: ImportType): string {
  if (importType === 'learner') {
    return [
      'email,full_name,student_id,cohort_code',
      'student1@college.edu,Alex Rivera,001245,FALL-2026-CS1',
      'student2@college.edu,Jordan Lee,001246,FALL-2026-CS1',
      'student3@college.edu,Sam Taylor,001247,FALL-2026-CS2',
    ].join('\r\n')
  }

  // Staff template
  return [
    'email,full_name,role',
    'prof.miller@college.edu,Dr. Sarah Miller,teacher',
    'instructor.chen@college.edu,David Chen,teacher',
    'dept.admin@college.edu,Elena Rostova,admin',
  ].join('\r\n')
}

/**
 * Generates a downloadable CSV export of import row results with formula sanitization.
 */
export function generateResultExportCsv(
  rows: Array<{
    rowNumber: number
    email: string
    fullName?: string | null
    role: string
    studentIdentifier?: string | null
    validationStatus: string
    processingStatus: string
    errorMessage?: string | null
  }>
): string {
  const headers = [
    'Row Number',
    'Email',
    'Full Name',
    'Role',
    'Student ID',
    'Validation Status',
    'Processing Status',
    'Error Details',
  ]

  const lines = [headers.join(',')]

  for (const r of rows) {
    const line = [
      r.rowNumber,
      `"${sanitizeCsvCell(r.email).replace(/"/g, '""')}"`,
      `"${sanitizeCsvCell(r.fullName || '').replace(/"/g, '""')}"`,
      `"${sanitizeCsvCell(r.role).replace(/"/g, '""')}"`,
      `"${sanitizeCsvCell(r.studentIdentifier || '').replace(/"/g, '""')}"`,
      `"${sanitizeCsvCell(r.validationStatus).replace(/"/g, '""')}"`,
      `"${sanitizeCsvCell(r.processingStatus).replace(/"/g, '""')}"`,
      `"${sanitizeCsvCell(r.errorMessage || '').replace(/"/g, '""')}"`,
    ].join(',')
    lines.push(line)
  }

  return lines.join('\r\n')
}
