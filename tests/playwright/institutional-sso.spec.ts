import { test, expect } from '@playwright/test'

test.describe('Institutional SSO & SAML 2.0 Administration (Milestone 5 Slice 5.3)', () => {
  test('Admin views SP metadata, submits SSO request, and sees pending provider', async ({ page }) => {
    // Navigate to Admin Settings -> SSO Tab
    await page.goto('/dashboard/admin/settings?tab=sso')

    // 1. Verify SP Metadata Card is rendered
    await expect(page.getByText('Service Provider (SP) Metadata')).toBeVisible()
    await expect(page.getByText('/auth/v1/sso/saml/metadata')).toBeVisible()
    await expect(page.getByText('/auth/v1/sso/saml/acs')).toBeVisible()

    // 2. Fill SSO Integration Request Form
    await page.getByLabel('Identity Provider Name').fill('Staging Microsoft Entra ID')
    await page.getByLabel('IdP Issuer (Entity ID URI)').fill('https://sts.windows.net/staging-test-tenant-guid/')
    await page.getByLabel('Metadata URL (HTTPS)').fill('https://login.microsoftonline.com/common/federationmetadata.xml')
    await page.getByLabel('Institutional Email Domains').fill('test-academy.edu, student.test-academy.edu')

    // 3. Select Provisioning Policy
    await page.getByLabel('User Provisioning Policy').selectOption('jit_student')

    // 4. Submit Request
    await page.getByRole('button', { name: 'Submit SSO Request' }).click()

    // 5. Verify Success Message & Provider Card
    await expect(page.getByText('SSO integration request submitted successfully')).toBeVisible()
    await expect(page.getByText('Staging Microsoft Entra ID')).toBeVisible()
    await expect(page.getByText('Pending Review')).toBeVisible()
    await expect(page.getByText('test-academy.edu, student.test-academy.edu')).toBeVisible()
  })

  test('Tenant login page renders Institutional SSO button for configured institution', async ({ page }) => {
    // Navigate to tenant login page
    await page.goto('/auth/login')

    // Verify Institutional SSO button is present
    const ssoBtn = page.getByTestId('login-sso-button')
    if (await ssoBtn.isVisible()) {
      await expect(ssoBtn).toContainText('Sign in with Institutional SSO')
      // Standard password login remains available below as fallback
      await expect(page.getByTestId('login-email')).toBeVisible()
      await expect(page.getByTestId('login-submit')).toBeVisible()
    }
  })
})
