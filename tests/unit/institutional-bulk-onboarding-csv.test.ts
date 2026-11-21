/**
 * Institutional Bulk Onboarding CSV Parser & Sanitizer Tests
 * Milestone 5 Slice 5.5
 */

import { describe, it, expect } from 'vitest'
import {
  parseInstitutionalCsv,
  sanitizeCsvCell,
  isValidEmail,
  generateCsvTemplate,
  generateResultExportCsv,
  MAX_IMPORT_ROW_COUNT,
} from '@/lib/onboarding/csv-parser'

describe('Institutional CSV Parser & Sanitizer (Slice 5.5)', () => {
  it('parses valid learner CSV and preserves leading zeros in student IDs', () => {
    const csv = `email,full_name,student_id,cohort_code
student1@college.edu,Alex Rivera,001245,FALL-2026-CS1
student2@college.edu,Jordan Lee,000042,FALL-2026-CS1
`
    const result = parseInstitutionalCsv(csv, 'learner')
    expect(result.ok).toBe(true)
    expect(result.totalRows).toBe(2)
    expect(result.rows[0].email).toBe('student1@college.edu')
    expect(result.rows[0].studentIdentifier).toBe('001245')
    expect(result.rows[1].studentIdentifier).toBe('000042')
    expect(result.rows[0].cohortCode).toBe('FALL-2026-CS1')
    expect(result.rows[0].role).toBe('student')
  })

  it('parses staff CSV with custom roles', () => {
    const csv = `email,full_name,role
prof.miller@college.edu,Dr. Sarah Miller,teacher
dept.admin@college.edu,Elena Rostova,admin
tutor@college.edu,Sam Tutor,instructor
`
    const result = parseInstitutionalCsv(csv, 'staff', 'teacher')
    expect(result.ok).toBe(true)
    expect(result.totalRows).toBe(3)
    expect(result.rows[0].role).toBe('teacher')
    expect(result.rows[1].role).toBe('admin')
    expect(result.rows[2].role).toBe('teacher') // normalized from instructor
  })

  it('rejects empty CSV and files without header row', () => {
    expect(parseInstitutionalCsv('', 'learner').ok).toBe(false)
    expect(parseInstitutionalCsv('   ', 'learner').ok).toBe(false)
    expect(parseInstitutionalCsv('email,role\n', 'learner').ok).toBe(false)
  })

  it('rejects CSV exceeding maximum row limit', () => {
    const headers = 'email,full_name,student_id\n'
    const rows = Array.from({ length: MAX_IMPORT_ROW_COUNT + 5 }, (_, i) => `s${i}@test.edu,Student ${i},${i}\n`).join('')
    const result = parseInstitutionalCsv(headers + rows, 'learner')
    expect(result.ok).toBe(false)
    expect(result.error).toContain(`exceeds maximum limit of ${MAX_IMPORT_ROW_COUNT} rows`)
  })

  it('handles UTF-8 Byte Order Mark (BOM)', () => {
    const bomCsv = '\uFEFFemail,full_name\nstudent@college.edu,BOM Student\n'
    const result = parseInstitutionalCsv(bomCsv, 'learner')
    expect(result.ok).toBe(true)
    expect(result.rows[0].email).toBe('student@college.edu')
    expect(result.rows[0].fullName).toBe('BOM Student')
  })

  it('handles quoted fields and escaped commas', () => {
    const csv = `email,full_name,cohort_code
"user@college.edu","Smith, Dr. John","FALL, 2026"
`
    const result = parseInstitutionalCsv(csv, 'staff')
    expect(result.ok).toBe(true)
    expect(result.rows[0].fullName).toBe('Smith, Dr. John')
    expect(result.rows[0].cohortCode).toBe('FALL, 2026')
  })

  describe('CSV Formula Injection Defense (CWE-1236)', () => {
    it('neutralizes dangerous formula characters at the start of a cell', () => {
      expect(sanitizeCsvCell('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)")
      expect(sanitizeCsvCell('+cmd|"/C calc"!A0')).toBe("'+cmd|\"/C calc\"!A0")
      expect(sanitizeCsvCell('-1+1')).toBe("'-1+1")
      expect(sanitizeCsvCell('@IMPORTXML("url")')).toBe("'@IMPORTXML(\"url\")")
      expect(sanitizeCsvCell('\tMALICIOUS')).toBe("'\tMALICIOUS")
      expect(sanitizeCsvCell('\rMALICIOUS')).toBe("'\rMALICIOUS")
    })

    it('leaves safe alphanumeric content unchanged', () => {
      expect(sanitizeCsvCell('Alex Rivera')).toBe('Alex Rivera')
      expect(sanitizeCsvCell('student123@college.edu')).toBe('student123@college.edu')
      expect(sanitizeCsvCell('001245')).toBe('001245')
      expect(sanitizeCsvCell('')).toBe('')
      expect(sanitizeCsvCell(null)).toBe('')
    })

    it('generates export CSV with formula injection sanitization', () => {
      const exported = generateResultExportCsv([
        {
          rowNumber: 1,
          email: '=cmd|"/C calc"!A0',
          fullName: '+DangerousName',
          role: 'student',
          studentIdentifier: '00123',
          validationStatus: 'invalid',
          processingStatus: 'failed',
          errorMessage: 'Rejected formula',
        },
      ])

      expect(exported).toContain("'=cmd")
      expect(exported).toContain("'+DangerousName")
      expect(exported).toContain('"00123"')
    })
  })

  describe('Email Syntax Validation', () => {
    it('validates RFC-compliant email addresses', () => {
      expect(isValidEmail('student@college.edu')).toBe(true)
      expect(isValidEmail('first.last+tag@sub.domain.org')).toBe(true)
      expect(isValidEmail('user123@university.ac.uk')).toBe(true)
    })

    it('rejects invalid or malformed email addresses', () => {
      expect(isValidEmail('invalid-email')).toBe(false)
      expect(isValidEmail('@missinguser.com')).toBe(false)
      expect(isValidEmail('missingdomain@')).toBe(false)
      expect(isValidEmail('spaces in@email.com')).toBe(false)
      expect(isValidEmail('')).toBe(false)
    })
  })

  describe('Template Generation', () => {
    it('generates learner template with required headers', () => {
      const template = generateCsvTemplate('learner')
      expect(template).toContain('email,full_name,student_id,cohort_code')
      expect(template).toContain('001245')
    })

    it('generates staff template with role column', () => {
      const template = generateCsvTemplate('staff')
      expect(template).toContain('email,full_name,role')
      expect(template).toContain('teacher')
      expect(template).toContain('admin')
    })
  })
})
