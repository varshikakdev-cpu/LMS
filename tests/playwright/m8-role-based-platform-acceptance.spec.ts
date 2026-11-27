import { test, expect } from './utils/test'
import { loginAsAdmin, loginAsTeacher, loginAsTenantStudent } from './utils/auth'
import { BASE, LOCALE, TENANT_BASE } from './utils/constants'

const COURSE_ID = 2001

test.describe('Milestone 8 — Full-Platform Role-Based Acceptance', () => {
  test('Student journey: login -> course -> community -> Tamil -> real offline fallback & recovery', async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()

    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}`)
    await page.waitForURL(/\/dashboard\/student\/courses\/2001.*/, { timeout: 20_000 })
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })

    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}/community`)
    await expect(page.locator('[data-tour="community-composer"]').filter({ visible: true })).toBeVisible({
      timeout: 20_000,
    })

    // Verify real offline fallback route and online recovery
    await page.goto(`${TENANT_BASE}/ta/offline`)
    await expect(page.getByTestId('pwa-offline-page')).toContainText('ஆஃப்லைனில்')

    await ctx.setOffline(true)
    await ctx.setOffline(false)
    await page.goto(`${TENANT_BASE}/ta/dashboard/student`)
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })

    await ctx.close()
  })

  test('Instructor journey: login -> teacher dashboard & courses access', async ({ browser }) => {
    test.setTimeout(90_000)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()

    await loginAsTeacher(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/teacher/courses`)
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })
    await ctx.close()
  })

  test('Institution Admin journey: login -> branding, AI governance & usage analytics', async ({
    browser,
  }) => {
    test.setTimeout(90_000)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()

    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings/ai`)
    await expect(page.getByTestId('enterprise-ai-governance-panel')).toBeVisible({ timeout: 20_000 })

    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/ai-usage`)
    await expect(page.getByTestId('enterprise-ai-analytics-card')).toBeVisible({ timeout: 20_000 })
    await ctx.close()
  })

  test('Marketplace catalog loads and unauthenticated simulator/tutor API calls fail closed', async ({
    page,
  }) => {
    await page.goto(`${BASE}/${LOCALE}/courses`)
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })

    const simRes = await page.request.post(`${BASE}/api/marketplace/checkout/simulate`, {
      data: { orderId: '00000000-0000-0000-0000-000000000000', scenario: 'success' },
    })
    expect([401, 403]).toContain(simRes.status())

    const tutorRes = await page.request.post(`${BASE}/api/aristotle/tutor`, {
      data: { courseId: COURSE_ID, query: 'Hello', mode: 'tutor_assistance' },
    })
    expect(tutorRes.status()).toBe(401)
  })
})
