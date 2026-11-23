import { test, expect } from './utils/test'
import { loginAsAdmin, loginAsStudent } from './utils/auth'
import { TENANT_BASE } from './utils/constants'

/**
 * Milestone 5 Slice 5.5 — Institutional Bulk Onboarding & Cohort Management Journeys
 */

test.describe('Institutional Bulk Onboarding & Cohorts (Slice 5.5)', () => {
  test.describe('Admin Workflows & Bulk Onboarding Desk', () => {
    test.beforeEach(async ({ page }) => {
      await loginAsAdmin(page)
    })

    test('admin accesses onboarding desk and verifies layout and navigation tabs', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin/onboarding`)

      // 1. Verify Page Heading
      await expect(page.getByRole('heading', { name: /Institutional Onboarding & Cohorts/i })).toBeVisible()

      // 2. Verify Tab Pills
      const csvTab = page.getByRole('button', { name: /CSV Imports/i })
      const cohortsTab = page.getByRole('button', { name: /Cohorts/i })
      const seatsTab = page.getByRole('button', { name: /Seat Capacity/i })

      await expect(csvTab).toBeVisible()
      await expect(cohortsTab).toBeVisible()
      await expect(seatsTab).toBeVisible()

      // 3. Verify Overview Stat Strip
      await expect(page.getByText('Available Seats')).toBeVisible()
      await expect(page.getByText('Active Learners & Staff')).toBeVisible()
      await expect(page.getByText('Pending Invitations')).toBeVisible()
    })

    test('admin interacts with CSV Import Wizard and template downloads', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin/onboarding`)

      // Step 1: Select Type & Template
      await expect(page.getByText('Step 1 of 4: Select Roster Type & Download Template')).toBeVisible()
      await expect(page.getByText('Learner Roster')).toBeVisible()
      await expect(page.getByText('Staff & Faculty Invitations')).toBeVisible()

      // Verify template download buttons exist
      const downloadTemplateBtn = page.getByRole('button', { name: /Download Sample Template/i })
      await expect(downloadTemplateBtn).toBeVisible()

      // Proceed to Step 2
      const continueBtn = page.getByRole('button', { name: /Continue to Upload/i })
      await expect(continueBtn).toBeVisible()
      await continueBtn.click()

      // Step 2: Upload CSV File
      await expect(page.getByText('Step 2 of 4: Upload CSV File')).toBeVisible()
      const backBtn = page.getByRole('button', { name: /Back/i })
      await expect(backBtn).toBeVisible()
      await backBtn.click()

      // Should return to Step 1
      await expect(page.getByText('Step 1 of 4: Select Roster Type & Download Template')).toBeVisible()
    })

    test('admin manages academic cohorts and course distribution modal', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin/onboarding`)

      // Switch to Cohorts Tab
      const cohortsTab = page.getByRole('button', { name: /Cohorts/i })
      await cohortsTab.click()

      // Verify Cohort Management Card
      await expect(page.getByText('Academic Cohort Management')).toBeVisible()
      const createCohortBtn = page.getByRole('button', { name: /Create Cohort/i })
      await expect(createCohortBtn).toBeVisible()

      // Open Create Cohort Modal
      await createCohortBtn.click()
      await expect(page.getByText('Create Academic Cohort')).toBeVisible()
      await expect(page.getByPlaceholder(/e\.g\. Computer Science - Year 1/i)).toBeVisible()
      await expect(page.getByPlaceholder(/e\.g\. CS-2026-FALL/i)).toBeVisible()

      // Cancel modal
      const cancelBtn = page.getByRole('button', { name: /Cancel/i })
      await cancelBtn.click()
      await expect(page.getByText('Create Academic Cohort')).not.toBeVisible()
    })

    test('admin inspects seat utilization and capacity threshold meter', async ({ page }) => {
      await page.goto(`${TENANT_BASE}/dashboard/admin/onboarding`)

      // Switch to Seat Capacity Tab
      const seatsTab = page.getByRole('button', { name: /Seat Capacity/i })
      await seatsTab.click()

      // Verify Seat Utilization Card
      await expect(page.getByText('Institutional Seat Allocation & Utilization')).toBeVisible()
      await expect(page.getByText(/Utilization:/i)).toBeVisible()
      await expect(page.getByText('Active')).toBeVisible()
      await expect(page.getByText('Pending')).toBeVisible()
      await expect(page.getByText('Quota')).toBeVisible()
    })
  })

  test.describe('Role & Permission Isolation', () => {
    test('student role is denied access to institutional bulk onboarding', async ({ page }) => {
      await loginAsStudent(page)
      await page.goto(`${TENANT_BASE}/dashboard/admin/onboarding`)

      // Student must not see the admin onboarding desk; redirected away
      await expect(page.getByText('Institutional Onboarding & Cohorts')).not.toBeVisible()
      await expect(page).not.toHaveURL(new RegExp('/dashboard/admin/onboarding$'))
    })
  })
})
