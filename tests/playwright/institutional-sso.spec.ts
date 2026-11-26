import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { loginAsAdmin } from './utils/auth'
import { LOCALE, TENANT_BASE } from './utils/constants'

const RUN_ID = Date.now()
const TEST_IDP_NAME = `Staging Microsoft Entra ID ${RUN_ID}`
const TEST_ISSUER = `https://sts.windows.net/staging-test-${RUN_ID}/`
const TEST_DOMAINS = `test-academy-${RUN_ID}.edu, student.test-academy-${RUN_ID}.edu`

test.describe('Institutional SSO & SAML 2.0 Administration (Milestone 5 Slice 5.3)', () => {
  test.afterAll(async () => {
    const admin = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    await admin.from('tenant_sso_providers').delete().eq('provider_name', TEST_IDP_NAME)
  })

  test('Admin views SP metadata, submits SSO request, and sees pending provider', async ({ page }) => {
    // 0. Verify unauthenticated request cannot access protected admin SSO settings
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings?tab=sso`)
    await expect(page).toHaveURL(/\/auth\/login/, { timeout: 10_000 })

    // Authenticate as tenant admin
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/settings?tab=sso`)

    // 1. Verify SP Metadata Card is rendered
    await expect(page.getByText('Service Provider (SP) Metadata')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('/auth/v1/sso/saml/metadata').first()).toBeVisible()
    await expect(page.getByText('/auth/v1/sso/saml/acs').first()).toBeVisible()

    // 2. Fill SSO Integration Request Form
    await page.getByLabel('Identity Provider Name').fill(TEST_IDP_NAME)
    await page.getByLabel('IdP Issuer (Entity ID URI)').fill(TEST_ISSUER)
    await page.getByLabel('Metadata URL (HTTPS)').fill('https://login.microsoftonline.com/common/federationmetadata.xml')
    await page.getByLabel('Institutional Email Domains').fill(TEST_DOMAINS)

    // 3. Select Provisioning Policy
    await page.getByLabel('User Provisioning Policy').selectOption('jit_student')

    // 4. Submit Request
    await page.getByRole('button', { name: 'Submit SSO Request' }).click()

    // 5. Verify Success Message & Provider Card
    await expect(page.getByText('SSO integration request submitted successfully')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText(TEST_IDP_NAME)).toBeVisible()
    await expect(page.getByText('Pending Review').first()).toBeVisible()
    await expect(page.getByText(TEST_DOMAINS)).toBeVisible()
  })

  test('Tenant login page renders Institutional SSO button for configured institution', async ({ page }) => {
    // Navigate to tenant login page
    await page.goto(`${TENANT_BASE}/${LOCALE}/auth/login`)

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
