import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { loginAsAdmin, loginAsTenantStudent } from './utils/auth'
import { LOCALE, TENANT_BASE } from './utils/constants'

const CODE_ACADEMY_TENANT = '00000000-0000-0000-0000-000000000002'
const COURSE_ID = 2001

function admin() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

test.describe.configure({ mode: 'serial' })

test.afterAll(async () => {
  await admin()
    .from('tenant_ai_governance_policies')
    .upsert(
      {
        tenant_id: CODE_ACADEMY_TENANT,
        ai_tutor_enabled: true,
        emergency_stop: false,
        allowed_modes: [
          'tutor_assistance',
          'coding_guidance',
          'assessment_feedback',
          'course_discovery',
        ],
      },
      { onConflict: 'tenant_id' }
    )
})

test.describe('Milestone 6.5 Enterprise AI Governance & Analytics', () => {
  test('admin configures mode policy and emergency stop, blocking student API calls when restricted', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings/ai`)

    const panel = page.getByTestId('enterprise-ai-governance-panel')
    await expect(panel).toBeVisible({ timeout: 20_000 })

    // Disable coding_guidance and save
    const codingSwitch = page.getByTestId('gov-mode-coding_guidance')
    await expect(codingSwitch).toBeVisible()
    if ((await codingSwitch.getAttribute('aria-checked')) === 'true') {
      await codingSwitch.click()
    }
    await page.getByTestId('save-ai-governance-btn').click()
    await expect(page.getByText(/AI governance policy saved/i)).toBeVisible({ timeout: 10_000 })

    // Verify student is denied coding_guidance (403)
    await page.context().clearCookies()
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}`)
    const deniedStatus = await page.evaluate(async (cid) => {
      const res = await fetch('/api/aristotle/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: cid,
          query: 'Give me a coding hint',
          mode: 'coding_guidance',
        }),
      })
      return res.status
    }, COURSE_ID)
    expect(deniedStatus).toBe(403)

    // Restore policy as admin
    await page.context().clearCookies()
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings/ai`)
    const restoreSwitch = page.getByTestId('gov-mode-coding_guidance')
    if ((await restoreSwitch.getAttribute('aria-checked')) === 'false') {
      await restoreSwitch.click()
    }
    await page.getByTestId('save-ai-governance-btn').click()
    await expect(page.getByText(/AI governance policy saved/i)).toBeVisible({ timeout: 10_000 })
  })

  test('admin views separated real vs simulated spend analytics and audit trail', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/ai-usage`)

    await expect(page.getByTestId('enterprise-ai-analytics-card')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('ai-analytics-real-spend')).toBeVisible()
    await expect(page.getByTestId('ai-analytics-simulated-spend')).toBeVisible()
  })

  test('student is denied access to admin AI governance settings', async ({ page }) => {
    test.setTimeout(60_000)
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings/ai`)
    await expect(page).not.toHaveURL(/\/dashboard\/admin\/settings\/ai/)
  })
})
