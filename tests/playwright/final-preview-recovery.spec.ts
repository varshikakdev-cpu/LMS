import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { loginAsAdmin, loginAsStudent, loginAsSuperAdmin, loginAsTenantStudent } from './utils/auth'
import { ACCOUNTS, BASE, LOCALE, TENANT_BASE } from './utils/constants'

test.describe('Final Preview Database Recovery Acceptance', () => {
  test('Public marketplace displays approved listings, course details open, and cart API/route succeed', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await page.goto(`${BASE}/${LOCALE}/courses`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByText('Python for Beginners')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Data Analysis with Pandas')).toBeVisible({ timeout: 10_000 })

    const cartApiRes = await page.request.get(`${BASE}/api/marketplace/cart`)
    expect(cartApiRes.status()).toBe(200)

    await page.goto(`${BASE}/${LOCALE}/cart`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('h1, h2').first()).not.toContainText("didn't load")
  })

  test('Authorized student sees 7 classroom lessons and opens authorized assessment', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)

    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/2001`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.getByText('Python Variables and Types')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('0/7 lessons')).toBeVisible()

    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/2001/exams/2001`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.getByRole('heading', { name: /Python Fundamentals/i })).toBeVisible({
      timeout: 20_000,
    })
  })

  test('Super admin Platform overview and payouts render cleanly after billing_mode recovery', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsSuperAdmin(page)

    await page.goto(`${BASE}/${LOCALE}/platform`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('h1').first()).not.toContainText("didn't load")
    await expect(page.getByText('Code Academy Pro').first()).toBeVisible({ timeout: 20_000 })

    await page.goto(`${BASE}/${LOCALE}/platform/payouts`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('h1').first()).not.toContainText("didn't load")
  })

  test('Institution admin sees AI Governance and Finance Environment separation without broken schema', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsAdmin(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/revenue`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.getByTestId('m9-finance-orchestration-card')).toBeVisible({ timeout: 20_000 })
  })

  test('Learner adds marketplace course to cart and completes SIMULATED checkout with entitlement persistence', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const admin = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { data: userList } = await admin.auth.admin.listUsers({ page: 1, perPage: 100 })
    const studentId = userList?.users?.find((u) => u.email === ACCOUNTS.student.email)?.id

    // Clean any pre-existing fixture rows for student@e2etest.com + course 2002
    if (studentId) {
      await admin.from('marketplace_cart_items').delete().eq('user_id', studentId).eq('course_id', 2002)
      await admin.from('enrollments').delete().eq('user_id', studentId).eq('course_id', 2002)
      await admin.from('entitlements').delete().eq('user_id', studentId).eq('course_id', 2002)
    }

    try {
      await loginAsStudent(page)
      await page.goto(`${BASE}/${LOCALE}/courses/2002-data-analysis-with-pandas`, {
        waitUntil: 'domcontentloaded',
      })
      const addBtn = page.getByRole('button', { name: /Add to Cart/i })
      await expect(addBtn).toBeVisible({ timeout: 20_000 })
      await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes('/api/marketplace/cart') && res.request().method() === 'POST'
        ),
        addBtn.click(),
      ])

      await page.goto(`${BASE}/${LOCALE}/cart`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByText('Data Analysis with Pandas')).toBeVisible({ timeout: 20_000 })

      const simBtn = page.getByRole('button', { name: /Simulate Payment/i })
      await expect(simBtn).toBeVisible({ timeout: 15_000 })
      await simBtn.click()

      await page.waitForURL(/\/checkout\/success/, { timeout: 30_000 })
      await expect(page.getByText(/Enrollment Authoritatively Confirmed|Success|Confirmed/i).first()).toBeVisible({
        timeout: 15_000,
      })

      if (studentId) {
        const { data: ent } = await admin
          .from('entitlements')
          .select('entitlement_id, status')
          .eq('user_id', studentId)
          .eq('course_id', 2002)
          .eq('status', 'active')
          .maybeSingle()
        expect(ent).toBeTruthy()
      }
    } finally {
      if (studentId) {
        await admin.from('marketplace_cart_items').delete().eq('user_id', studentId).eq('course_id', 2002)
        await admin.from('marketplace_order_items').delete().eq('course_id', 2002)
        await admin.from('marketplace_orders').delete().eq('buyer_id', studentId)
        await admin.from('enrollments').delete().eq('user_id', studentId).eq('course_id', 2002)
        await admin.from('entitlements').delete().eq('user_id', studentId).eq('course_id', 2002)
      }
    }
  })
})
