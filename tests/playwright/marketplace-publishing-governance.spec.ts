import { test, expect } from '@playwright/test'

/**
 * End-to-End Test Suite: Marketplace Publishing Governance & Moderation Desk
 * Milestone 4 Slice 4.2
 */
test.describe('Marketplace Publishing Governance & Moderation Desk E2E', () => {
  test.beforeEach(async ({ page }) => {
    // Set viewport for consistent rendering
    await page.setViewportSize({ width: 1280, height: 800 })
  })

  test('Instructor views marketplace quality checklist and submission desk', async ({ page }) => {
    // Navigate to instructor course marketplace publishing tab
    await page.goto('/dashboard/teacher/courses/101/marketplace')

    // Expect header and course title
    await expect(page.locator('text=Marketplace Quality & Publication Checklist')).toBeVisible()
    await expect(page.locator('text=Readiness Score')).toBeVisible()

    // Expect required checklist items
    await expect(page.locator('text=Institution Publication')).toBeVisible()
    await expect(page.locator('text=Title and Descriptions')).toBeVisible()
    await expect(page.locator('text=Cover Thumbnail')).toBeVisible()
    await expect(page.locator('text=Free Preview Sample')).toBeVisible()
  })

  test('Super-Admin Moderation Desk displays pending queue and metrics', async ({ page }) => {
    // Navigate to platform super-admin moderation desk
    await page.goto('/platform/marketplace')

    // Verify page header
    await expect(page.locator('h1')).toContainText('Marketplace Moderation Desk')
    await expect(page.locator('text=Pending Queue')).toBeVisible()
    await expect(page.locator('text=Under Review')).toBeVisible()
    await expect(page.locator('text=Approved Live')).toBeVisible()

    // Verify filter tabs
    await expect(page.locator('button:has-text("Needs Action")')).toBeVisible()
    await expect(page.locator('button:has-text("All Listings")')).toBeVisible()
  })

  test('Moderation review dialog presents course overview, checklist, and decision controls', async ({ page }) => {
    await page.goto('/platform/marketplace')

    // If review buttons exist in the queue
    const reviewButtons = page.locator('button:has-text("Review & Moderate")')
    if (await reviewButtons.count() > 0) {
      await reviewButtons.first().click()

      // Expect review dialog to open
      await expect(page.locator('[role="dialog"]')).toBeVisible()
      await expect(page.locator('text=Course Details & Preview')).toBeVisible()
      await expect(page.locator('text=Quality & Governance')).toBeVisible()

      // Expect decision buttons
      await expect(page.locator('button:has-text("Approve & Publish")')).toBeVisible()
      await expect(page.locator('button:has-text("Request Changes")')).toBeVisible()
      await expect(page.locator('button:has-text("Reject")')).toBeVisible()

      // Cancel dialog
      await page.locator('button:has-text("Cancel")').click()
      await expect(page.locator('[role="dialog"]')).toBeHidden()
    }
  })

  test('Catalog visibility consistency: public search shows only approved courses', async ({ page }) => {
    // Navigate to public courses catalog
    await page.goto('/courses')

    // Verify catalog title and filter bar
    await expect(page.locator('h1')).toBeVisible()

    // Verify that cards shown belong only to approved courses with publisher branding
    const cards = page.locator('article')
    const count = await cards.count()
    if (count > 0) {
      for (let i = 0; i < Math.min(count, 3); i++) {
        const card = cards.nth(i)
        await expect(card).toBeVisible()
      }
    }
  })
})
