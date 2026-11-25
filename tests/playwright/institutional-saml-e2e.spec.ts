import { test, expect } from './utils/test'
import { BASE, TENANT_BASE, LOCALE } from './utils/constants'

const LOCAL_IDP_METADATA_URL = 'http://localhost:8088/metadata'

test.describe('Real Local SAML 2.0 End-to-End Browser Flow (M5-S5B)', () => {
  test('Complete SAML SP-initiated login, PKCE callback, JIT provisioning, tenant isolation, and logout', async ({ page, context }) => {
    // Only execute when the local disposable SAML IdP server is active
    let idpReachable = false
    try {
      const res = await fetch(LOCAL_IDP_METADATA_URL)
      idpReachable = res.ok
    } catch {
      idpReachable = false
    }
    test.skip(!idpReachable, 'Local disposable SAML IdP is not running on port 8088')

    // 1. Open MAKT institutional login page on tenant subdomain
    await page.goto(`${TENANT_BASE}/${LOCALE}/auth/login`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('login-title')).toBeVisible({ timeout: 20_000 })

    // 2. Verify Institutional SSO button is rendered and click it
    const ssoBtn = page.getByTestId('login-sso-button')
    await expect(ssoBtn).toBeVisible()
    await ssoBtn.click()

    // 3. Verify browser redirects to Local IdP with AuthnRequest and RelayState
    await page.waitForURL(/http:\/\/localhost:8088\/sso/, { timeout: 20_000 })
    const idpUrl = new URL(page.url())
    expect(idpUrl.searchParams.get('SAMLRequest')).toBeTruthy()
    expect(idpUrl.searchParams.get('RelayState')).toBeTruthy()
    await expect(page.getByTestId('idp-title')).toContainText('MAKT Local SAML 2.0 Identity Provider')

    // 4. Authenticate at IdP with a fresh synthetic test student identity
    const testEmail = `e2e-browser-${Date.now()}@local-saml.test`
    await page.getByTestId('idp-email').fill(testEmail)
    await page.getByTestId('idp-first-name').fill('Elena')
    await page.getByTestId('idp-last-name').fill('Federation')

    // 5. Submit IdP form -> triggers XMLDSIG signed HTTP-POST to GoTrue ACS
    // -> GoTrue redirects with PKCE code to /api/auth/callback
    // -> /api/auth/callback exchanges code, JIT provisions student, sets cookies, redirects to /dashboard/student
    await page.getByTestId('idp-submit').click()
    await page.waitForURL(/\/dashboard\/student/, { timeout: 30_000 })

    // 6. Confirm Next.js session cookies exist and are scoped cleanly
    const cookies = await context.cookies()
    const authCookies = cookies.filter((c) => c.name.startsWith('sb-'))
    expect(authCookies.length).toBeGreaterThan(0)
    expect(page.url()).toContain('code-academy.lvh.me')
    expect(page.url()).toContain('/dashboard/student')

    // 7. Authorization boundary: JIT SAML student CANNOT escalate to admin dashboard
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin`, { waitUntil: 'domcontentloaded' })
    await page.waitForURL(/\/dashboard\/student/, { timeout: 15_000 })
    expect(page.url()).not.toContain('/dashboard/admin')

    // 8. Multi-tenant isolation: Code Academy SAML student CANNOT access foreign tenant dashboard
    await page.goto(`${BASE}/${LOCALE}/dashboard/student`, { waitUntil: 'domcontentloaded' })
    await page.waitForURL(/\/join-school|\/create-school|\/auth\/login/, { timeout: 15_000 })
    expect(page.url()).not.toContain('/dashboard/student')

    // 9. Logout / session termination check
    await context.clearCookies()
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student`, { waitUntil: 'domcontentloaded' })
    await page.waitForURL(/\/auth\/login/, { timeout: 15_000 })
    expect(page.url()).toContain('/auth/login')
  })
})
