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

test.describe('Milestone 6.6 Consolidated End-to-End User Journey', () => {
  test('full M6.1–M6.5 journey: admin governance -> community -> Aristotle -> Tamil -> emergency stop -> logout denial', async ({
    page,
  }) => {
    test.setTimeout(120_000)

    // 1. Admin configures governance policy
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings/ai`)
    await expect(page.getByTestId('enterprise-ai-governance-panel')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('save-ai-governance-btn').click()
    await expect(page.getByText(/AI governance policy saved/i)).toBeVisible({ timeout: 10_000 })

    // 2. Student enters course community and verifies feed renders
    await page.context().clearCookies()
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}/community`)
    await expect(page.locator('[data-tour="community-composer"]').filter({ visible: true })).toBeVisible({
      timeout: 20_000,
    })

    // 3. Student opens Aristotle, selects mode, gets simulated response
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}`)
    const openBtn = page.getByRole('button', { name: /^Open Aristotle$/i })
    await expect(openBtn).toBeVisible({ timeout: 20_000 })
    const dialog = page.getByRole('dialog')
    await expect(async () => {
      if (!(await dialog.isVisible())) await openBtn.click()
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 20_000 })

    await dialog.getByTestId('aristotle-mode-tutor_assistance').click()
    const input = dialog.locator('textarea')
    await input.fill('Explain recursion base case')
    await input.press('Enter')
    await expect(dialog.getByTestId('aristotle-simulated-banner')).toBeVisible({ timeout: 20_000 })

    // 4. Student switches to Tamil locale cleanly
    await page.goto(`${TENANT_BASE}/ta/dashboard/student/courses/${COURSE_ID}`)
    await expect(page.getByRole('button', { name: /^அரிஸ்டாட்டிலை திற$/i })).toBeVisible({ timeout: 20_000 })

    // 5. Admin activates emergency stop -> student API call denied (403)
    await page.context().clearCookies()
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings/ai`)
    const emergencyToggle = page.getByTestId('ai-emergency-stop-toggle')
    await expect(emergencyToggle).toBeVisible({ timeout: 20_000 })
    if ((await emergencyToggle.getAttribute('aria-checked')) === 'false') {
      await emergencyToggle.click()
      await expect(page.getByText(/Emergency AI stop enabled/i)).toBeVisible({ timeout: 10_000 })
    }

    await page.context().clearCookies()
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student`)
    const blockedStatus = await page.evaluate(async (cid) => {
      const res = await fetch('/api/aristotle/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId: cid, query: 'Hello', mode: 'tutor_assistance' }),
      })
      return res.status
    }, COURSE_ID)
    expect(blockedStatus).toBe(403)

    // 6. Restore emergency stop & verify unauthenticated request fails (401)
    await page.context().clearCookies()
    const unauthStatus = await page.evaluate(async (cid) => {
      const res = await fetch('/api/aristotle/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId: cid, query: 'Hello', mode: 'tutor_assistance' }),
      })
      return res.status
    }, COURSE_ID)
    expect(unauthStatus).toBe(401)
  })
})
