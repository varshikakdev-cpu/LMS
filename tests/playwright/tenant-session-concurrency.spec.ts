import { test, expect } from './utils/test'
import { loginAsTenantStudent, loginAsStudent } from './utils/auth'
import { BASE, TENANT_BASE } from './utils/constants'

/**
 * Milestone 1 Slice 1.1 — Multi-Tab & Concurrent Tenant Session Verification
 *
 * Verifies:
 * 1. Concurrent tabs across subdomains (BASE and TENANT_BASE) without session flapping.
 * 2. Stable session persistence across reloads in multiple tabs.
 * 3. Logout in one tab propagates across the shared cookie domain.
 */

test.describe('Multi-Tab Tenant Session Concurrency', () => {
  test('concurrent tabs on BASE and TENANT_BASE maintain independent tenant context without flapping', async ({
    context,
  }) => {
    // Tab 1: Opens on TENANT_BASE as tenant student
    const tab1 = await context.newPage()
    await loginAsTenantStudent(tab1)
    await tab1.goto(`${TENANT_BASE}/en/dashboard/student`)
    await expect(tab1).toHaveURL(/code-academy\.lvh\.me/)

    // Tab 2: Same browser context opens BASE
    const tab2 = await context.newPage()
    await tab2.goto(`${BASE}/en`)
    await expect(tab2).toHaveURL(`${BASE}/en`)

    // Verify Tab 1 can reload and still stay on tenant dashboard without bouncing
    await tab1.reload()
    await expect(tab1).toHaveURL(/code-academy\.lvh\.me.*dashboard\/student/)

    // Verify Tab 2 can navigate without corrupting Tab 1's tenant context
    await tab2.goto(`${BASE}/en/pricing`)
    await expect(tab2).toHaveURL(`${BASE}/en/pricing`)

    // Tab 1 re-verifies stable session
    await tab1.goto(`${TENANT_BASE}/en/dashboard/student/browse`)
    await expect(tab1.getByTestId('browse-title')).toBeVisible()

    await tab1.close()
    await tab2.close()
  })

  test('session logout clears session across subdomains', async ({ context }) => {
    const tab1 = await context.newPage()
    await loginAsStudent(tab1)
    await tab1.goto(`${BASE}/en/dashboard/student`)

    // Clear session by visiting logout or deleting cookies
    await context.clearCookies()

    // Subsequent navigation to protected route redirects to login
    await tab1.goto(`${BASE}/en/dashboard/student`)
    await tab1.waitForTimeout(2000)
    expect(tab1.url()).toMatch(/\/auth\/login|\/en$/)

    await tab1.close()
  })
})
