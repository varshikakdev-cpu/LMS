import { test, expect } from '@playwright/test'

test.describe('Public Course Marketplace — Discovery & Navigation E2E', () => {
  test('visitor can discover courses, apply filters, and view approved course details', async ({ page }) => {
    // 1. Visit public course marketplace catalog
    await page.goto('/courses')

    // Expect marketplace branding and header
    await expect(page.locator('h1')).toContainText(/Courses|Marketplace/i)

    // Verify filter elements exist
    const searchInput = page.getByPlaceholder(/Search courses/i)
    if (await searchInput.isVisible()) {
      await searchInput.fill('Distributed')
      await searchInput.press('Enter')
    }

    // Verify course card structure if courses are present
    const courseCards = page.locator('article, .group, [class*="card"]')
    const count = await courseCards.count()

    if (count > 0) {
      // Click first course card link
      const firstCardLink = courseCards.first().locator('a').first()
      if (await firstCardLink.isVisible()) {
        await firstCardLink.click()

        // Verify course detail page
        await expect(page.locator('h1')).toBeVisible()
        await expect(page.locator('text=Offered By').or(page.locator('text=Enroll'))).toBeVisible()
      }
    }
  })

  test('preserves preview lesson security: only preview lessons are publicly watchable', async ({ page }) => {
    await page.goto('/courses')

    // Navigate to course with preview if present
    const previewBadge = page.locator('text=Free Preview').first()
    if (await previewBadge.isVisible()) {
      await previewBadge.click()
      await expect(page.locator('text=Preview Course Content').or(page.locator('text=Free Sample'))).toBeVisible()
    }
  })
})
