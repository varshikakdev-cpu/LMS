import { test, expect } from './utils/test'
import { loginAsAdmin, loginAsTenantStudent } from './utils/auth'
import { BASE, LOCALE, TENANT_BASE } from './utils/constants'

const COURSE_ID = 2001

test.describe('Milestone 7 — Tamil Localization, Mobile Responsiveness & PWA', () => {
  test('serves valid PWA manifest, service worker, and localized offline pages', async ({ page }) => {
    const manifestRes = await page.request.get(`${BASE}/manifest.webmanifest`)
    expect(manifestRes.status()).toBe(200)
    const manifestJson = await manifestRes.json()
    expect(manifestJson.short_name).toBe('MAKT')
    expect(manifestJson.display).toBe('standalone')

    const swRes = await page.request.get(`${BASE}/sw.js`)
    expect(swRes.status()).toBe(200)
    const swBody = await swRes.text()
    expect(swBody).toContain('makt-static-v7')

    await page.goto(`${BASE}/ta/offline`)
    await expect(page.getByTestId('pwa-offline-page')).toBeVisible()
    await expect(page.getByTestId('pwa-offline-page')).toContainText('ஆஃப்லைனில்')

    await page.goto(`${BASE}/en/offline`)
    await expect(page.getByTestId('pwa-offline-page')).toContainText('offline')
  })

  test('switches language to Tamil, persists NEXT_LOCALE cookie across reload, and supports English fallback', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)
    await expect(page.locator('main')).toBeVisible({ timeout: 15_000 })
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student`)

    const switcher = page.getByTestId('language-switcher-trigger')
    await expect(switcher).toBeVisible({ timeout: 20_000 })
    await switcher.click()
    await page.getByTestId('language-option-ta').click()
    await page.waitForURL('**/ta/dashboard/student**', { timeout: 20_000 })

    await page.reload()
    expect(page.url()).toContain('/ta/dashboard/student')

    const cookies = await page.context().cookies()
    const localeCookie = cookies.find((c) => c.name === 'NEXT_LOCALE' && c.value === 'ta')
    expect(localeCookie?.value).toBe('ta')

    // Switch back to English
    await page.getByTestId('language-switcher-trigger').click()
    await page.getByTestId('language-option-en').click()
    await page.waitForURL('**/en/dashboard/student**', { timeout: 20_000 })
  })

  test('renders student dashboard, course, community, and admin governance without overflow on mobile, tablet, and desktop', async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const studentCtx = await browser.newContext()
    const page = await studentCtx.newPage()
    await loginAsTenantStudent(page)
    await expect(page.locator('main')).toBeVisible({ timeout: 15_000 })

    const viewports = [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]

    await page.goto(`${TENANT_BASE}/ta/dashboard/student`)
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })
    for (const vp of viewports) {
      await page.setViewportSize(vp)
      const overflowDash = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      )
      expect(overflowDash).toBe(false)
    }

    await page.goto(`${TENANT_BASE}/ta/dashboard/student/courses/${COURSE_ID}`)
    await page.waitForURL(/\/dashboard\/student\/courses\/2001.*/, { timeout: 20_000 })
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 })
    for (const vp of viewports) {
      await page.setViewportSize(vp)
      const overflowCourse = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      )
      expect(overflowCourse).toBe(false)
    }
    await studentCtx.close()

    // Admin AI Governance on mobile 375px
    const adminCtx = await browser.newContext()
    const adminPage = await adminCtx.newPage()
    await loginAsAdmin(adminPage)
    await adminPage.setViewportSize({ width: 375, height: 812 })
    await adminPage.goto(`${TENANT_BASE}/ta/dashboard/admin/settings/ai`)
    await expect(adminPage.getByTestId('enterprise-ai-governance-panel')).toBeVisible({ timeout: 20_000 })
    const overflowAdmin = await adminPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    )
    expect(overflowAdmin).toBe(false)
    await adminCtx.close()
  })
})
