import { test, expect } from './utils/test'
import { loginAsAdmin, loginAsStudent } from './utils/auth'
import { TENANT_BASE } from './utils/constants'

/**
 * Milestone 5 Slice 5.2 — Custom Domains & Enterprise Tenant Routing
 */

test.describe('Custom Domain Management (Slice 5.2)', () => {
  test.describe('Admin Custom Domain Workflows', () => {
    test.beforeEach(async ({ page }) => {
      await loginAsAdmin(page)
    })

    test('settings page renders custom domain management tab and platform subdomain', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin/settings?tab=domain`)

      const domainManager = page.getByTestId('custom-domain-manager')
      await expect(domainManager).toBeVisible()
      await expect(domainManager.getByText('Standard Platform Subdomain')).toBeVisible()
      await expect(domainManager.getByText('Connect an Institution-Owned Domain')).toBeVisible()

      // Verify custom hostname input and button exist
      const hostnameInput = domainManager.locator('#custom-hostname')
      await expect(hostnameInput).toBeVisible()
      await expect(domainManager.getByRole('button', { name: /Connect Domain/i })).toBeVisible()
    })

    test('displays DNS instructions when entering custom domain', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin/settings?tab=domain`)

      const domainManager = page.getByTestId('custom-domain-manager')
      const hostnameInput = domainManager.locator('#custom-hostname')
      await hostnameInput.fill('portal.code-academy.org')
      await domainManager.getByRole('button', { name: /Connect Domain/i }).click()

      // Verify domain card or DNS instructions appear
      await expect(page.getByText('portal.code-academy.org').first()).toBeVisible({ timeout: 10_000 })
    })
  })

  test.describe('Security & Access Control', () => {
    test('student role is denied access to settings domain configuration', async ({ page }) => {
      await loginAsStudent(page)
      await page.goto(`${TENANT_BASE}/dashboard/admin/settings?tab=domain`)

      // Student must not see the custom domain manager; redirected away
      await expect(page.getByTestId('custom-domain-manager')).not.toBeVisible()
      await expect(page).not.toHaveURL(new RegExp('/dashboard/admin/settings.*'))
    })
  })
})
