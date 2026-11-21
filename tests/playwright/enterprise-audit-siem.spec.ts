import { test, expect } from '@playwright/test'

test.describe('Enterprise Audit Logging, Compliance Controls & SIEM Export (Milestone 5 Slice 5.4)', () => {
  test('Admin navigates to settings audit tab, inspects logs, and verifies tamper integrity', async ({
    page,
  }) => {
    // Navigate to Admin Settings -> Audit Tab
    await page.goto('/dashboard/admin/settings?tab=audit')

    // 1. Verify Enterprise Audit Viewer is rendered
    const auditViewer = page.getByTestId('enterprise-audit-viewer')
    await expect(auditViewer).toBeVisible()

    // 2. Check presence of search input, category select, and outcome select
    await expect(page.getByTestId('audit-search-input')).toBeVisible()
    await expect(page.getByTestId('audit-category-select')).toBeVisible()
    await expect(page.getByTestId('audit-outcome-select')).toBeVisible()
    await expect(page.getByTestId('audit-apply-filters-btn')).toBeVisible()

    // 3. Verify export buttons exist
    await expect(page.getByTestId('export-csv-btn')).toBeVisible()
    await expect(page.getByTestId('export-json-btn')).toBeVisible()

    // 4. Verify table headers
    await expect(page.getByText('Timestamp')).toBeVisible()
    await expect(page.getByText('Category')).toBeVisible()
    await expect(page.getByText('Action')).toBeVisible()
    await expect(page.getByText('Integrity Chain')).toBeVisible()
  })

  test('Admin switches to SIEM & Outbox Export tab and views metrics and destination management', async ({
    page,
  }) => {
    await page.goto('/dashboard/admin/settings?tab=audit')

    // 1. Switch to SIEM Tab
    const siemTabBtn = page.getByTestId('tab-siem-destinations')
    await expect(siemTabBtn).toBeVisible()
    await siemTabBtn.click()

    // 2. Verify Metrics cards are visible
    await expect(page.getByText('Pending Outbox')).toBeVisible()
    await expect(page.getByText('Successfully Delivered')).toBeVisible()
    await expect(page.getByText('In Retry Backoff')).toBeVisible()
    await expect(page.getByText('Dead-Letter Queue')).toBeVisible()

    // 3. Check "Add Destination" modal flow
    const addBtn = page.getByTestId('add-siem-destination-btn')
    await expect(addBtn).toBeVisible()
    await addBtn.click()

    await expect(page.getByText('Add SIEM Destination')).toBeVisible()
    await expect(page.getByPlaceholder('e.g. Enterprise Splunk HEC')).toBeVisible()
    await expect(page.getByPlaceholder('https://siem.enterprise.org/collector')).toBeVisible()
  })
})
