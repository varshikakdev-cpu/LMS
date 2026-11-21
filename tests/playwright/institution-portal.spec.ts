import { test, expect } from './utils/test'
import { loginAsAdmin, loginAsStudent } from './utils/auth'
import { TENANT_BASE } from './utils/constants'

/**
 * Milestone 5 Slice 5.1 — Institutional Administration Portal & Multi-Tenant Workflows
 */

test.describe('Institutional Administration Portal (Slice 5.1)', () => {
  test.describe('Admin Workflows & Portal Controls', () => {
    test.beforeEach(async ({ page }) => {
      await loginAsAdmin(page)
    })

    test('admin dashboard renders institutional seat allocation widget', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin`)

      const seatWidget = page.getByTestId('seat-utilization-widget')
      await expect(seatWidget).toBeVisible()
      await expect(seatWidget.getByText('Institutional Seat Allocation')).toBeVisible()

      // Verify active, pending and available seats elements exist
      await expect(seatWidget.getByTestId('active-seats-count')).toBeVisible()
      await expect(seatWidget.getByTestId('invited-seats-count')).toBeVisible()
      await expect(seatWidget.getByTestId('available-seats-count')).toBeVisible()
    })

    test('appearance page renders institutional branding card with live preview', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin/appearance`)

      const brandingCard = page.getByTestId('institution-branding-card')
      await expect(brandingCard).toBeVisible()
      await expect(brandingCard.getByText('Institutional Theme & Identity')).toBeVisible()
      await expect(brandingCard.getByText('Live Institutional Preview')).toBeVisible()

      // Verify primary and secondary color inputs exist
      const primaryInput = brandingCard.locator('#primary-color')
      const secondaryInput = brandingCard.locator('#secondary-color')
      await expect(primaryInput).toBeVisible()
      await expect(secondaryInput).toBeVisible()

      // Verify font selector exists
      const fontSelect = brandingCard.locator('#font-family')
      await expect(fontSelect).toBeVisible()
    })
  })

  test.describe('Role & Permission Isolation', () => {
    test('student role is denied access to institutional admin portal', async ({ page }) => {
      await loginAsStudent(page)
      await page.goto(`${TENANT_BASE}/dashboard/admin`)

      // Student must not see the admin dashboard or seat widget; redirected to classroom/dashboard
      await expect(page.getByTestId('seat-utilization-widget')).not.toBeVisible()
      await expect(page).not.toHaveURL(new RegExp('/dashboard/admin$'))
    })
  })
})
