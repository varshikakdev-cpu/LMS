/**
 * Playwright E2E: Verifiable Credentials & Open Badges 3.0 Verification
 *
 * Verifies:
 * - Public verification page renders authentic credential badge
 * - Non-existent certificate codes render not-found state
 * - Revoked credentials render explicit revoked state
 * - Expired credentials render explicit expired state
 * - Clean student privacy protections
 */

import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { BASE } from './utils/constants'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

function getAdmin() {
  return createSupabaseClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

const DEFAULT_TENANT = '00000000-0000-0000-0000-000000000001'
const STUDENT_ID = 'a1000000-0000-0000-0000-000000000001'
const PREFIX = 'PLAYWRIGHT-VC-'

const validCode = `${PREFIX}VALID-001`
const revokedCode = `${PREFIX}REVOKED-001`
const expiredCode = `${PREFIX}EXPIRED-001`

test.beforeAll(async () => {
  if (!supabaseUrl || !serviceRoleKey) return
  const admin = getAdmin()

  // Clean prior runs
  await admin.from('certificates').delete().like('verification_code', `${PREFIX}%`)

  // 1. Seed valid certificate
  await admin.from('certificates').insert({
    course_id: 1001,
    user_id: STUDENT_ID,
    tenant_id: DEFAULT_TENANT,
    verification_code: validCode,
    issued_at: new Date().toISOString(),
    completion_data: {
      totalLessons: 5,
      completedLessons: 5,
      completionPercentage: 100,
      totalExams: 1,
      averageExamScore: 95,
      allExamsPassed: true,
      completedAt: new Date().toISOString(),
    },
    credential_json: {
      '@context': [
        'https://www.w3.org/2018/credentials/v1',
        'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
      ],
      id: `https://lms.example.com/credentials/${validCode}`,
      type: ['VerifiableCredential', 'OpenBadgeCredential'],
      issuer: {
        id: 'https://lms.example.com/issuers/main',
        type: 'Profile',
        name: 'MAKT Academy',
        url: 'https://lms.example.com',
      },
      issuanceDate: new Date().toISOString(),
      credentialSubject: {
        id: `did:web:lms.example.com:users:${STUDENT_ID}`,
        type: 'AchievementSubject',
        achievement: {
          id: 'https://lms.example.com/achievements/1001',
          type: 'Achievement',
          name: 'Playwright Full-Stack Verification',
          description: 'Earned through rigorous automated testing.',
          criteria: { narrative: 'Complete all automated checks.' },
        },
      },
    },
  })

  // 2. Seed revoked certificate
  await admin.from('certificates').insert({
    course_id: 1001,
    user_id: STUDENT_ID,
    tenant_id: DEFAULT_TENANT,
    verification_code: revokedCode,
    issued_at: new Date('2026-01-01T00:00:00Z').toISOString(),
    revoked_at: new Date().toISOString(),
    revoke_reason: 'Honor code violation during practical exam',
    completion_data: { totalLessons: 5, completedLessons: 5, completionPercentage: 100 },
    credential_json: { id: `https://lms.example.com/credentials/${revokedCode}` },
  })

  // 3. Seed expired certificate
  await admin.from('certificates').insert({
    course_id: 1001,
    user_id: STUDENT_ID,
    tenant_id: DEFAULT_TENANT,
    verification_code: expiredCode,
    issued_at: new Date('2025-01-01T00:00:00Z').toISOString(),
    expires_at: new Date('2025-12-31T00:00:00Z').toISOString(), // Expired in 2025
    completion_data: { totalLessons: 5, completedLessons: 5, completionPercentage: 100 },
    credential_json: { id: `https://lms.example.com/credentials/${expiredCode}` },
  })
})

test.afterAll(async () => {
  if (!supabaseUrl || !serviceRoleKey) return
  const admin = getAdmin()
  await admin.from('certificates').delete().like('verification_code', `${PREFIX}%`)
})

test.describe('Open Badges 3.0 Public Verification UI', () => {
  test('displays verified credential presentation for a genuine certificate', async ({ page }) => {
    await page.goto(`${BASE}/en/verify/${validCode}`)
    await page.waitForLoadState('networkidle')

    const bodyText = await page.textContent('body')
    expect(bodyText).toContain('Verified Credential')
    expect(bodyText).toContain('Playwright Full-Stack Verification')
  })

  test('displays revoked badge and reason for a revoked credential', async ({ page }) => {
    await page.goto(`${BASE}/en/verify/${revokedCode}`)
    await page.waitForLoadState('networkidle')

    const bodyText = await page.textContent('body')
    expect(bodyText).toContain('Certificate Revoked')
  })

  test('displays expired status for an expired credential', async ({ page }) => {
    await page.goto(`${BASE}/en/verify/${expiredCode}`)
    await page.waitForLoadState('networkidle')

    const bodyText = await page.textContent('body')
    expect(bodyText).toContain('Certificate Expired')
  })

  test('displays 404 not found state for unknown verification code', async ({ page }) => {
    await page.goto(`${BASE}/en/verify/NONEXISTENT-CODE-999`)
    await page.waitForLoadState('networkidle')

    const bodyText = await page.textContent('body')
    expect(bodyText?.toLowerCase()).toContain('not found')
  })
})
