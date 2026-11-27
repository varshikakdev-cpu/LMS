import { test, expect } from './utils/test'
import { loginAsAdmin, loginAsTenantStudent } from './utils/auth'
import { BASE, LOCALE, TENANT_BASE } from './utils/constants'

test.describe('Milestone 9 — Payment Gateways & Commercial Launch Readiness', () => {
  test('Admin finance revenue page displays explicit SIMULATED / SANDBOX / LIVE environment separation', async ({
    browser,
  }) => {
    test.setTimeout(90_000)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/revenue`)

    await expect(page.getByTestId('m9-finance-orchestration-card')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('m9-env-badge-simulated')).toBeVisible()
    await expect(page.getByTestId('m9-env-badge-sandbox')).toBeVisible()
    await expect(page.getByTestId('m9-env-badge-live')).toBeVisible()
    await ctx.close()
  })

  test('Student is denied admin finance access and Razorpay webhook fails closed when unconfigured', async ({
    browser,
  }) => {
    test.setTimeout(90_000)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/revenue`)
    await expect(page).not.toHaveURL(/\/dashboard\/admin\/revenue/)
    const webhookRes = await page.request.post(`${BASE}/api/payments/webhook/razorpay`, {
      data: { event: 'payment.captured' },
    })
    expect([401, 503]).toContain(webhookRes.status())
    await ctx.close()
  })
})
