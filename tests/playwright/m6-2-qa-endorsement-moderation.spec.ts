import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { loginAsAdmin, loginAsTenantStudent } from './utils/auth'
import { LOCALE, TENANT_BASE } from './utils/constants'

const CODE_ACADEMY_TENANT = '00000000-0000-0000-0000-000000000002'
const COURSE_ID = 2001
const MARK = `[M6.2-E2E ${Date.now()}]`

function admin() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

test.describe.configure({ mode: 'serial' })

test.afterAll(async () => {
  const { data } = await admin()
    .from('community_posts')
    .select('id')
    .eq('tenant_id', CODE_ACADEMY_TENANT)
    .ilike('content', `%${MARK}%`)
  const ids = (data ?? []).map((p) => p.id)
  if (ids.length) {
    await admin().from('community_posts').delete().in('id', ids)
  }
})

test.describe('Milestone 6.2 Community Q&A, Endorsement & Moderation', () => {
  test('student asks question, replies, instructor endorses answer, and moderation queue hides flagged content', async ({ page }) => {
    test.setTimeout(120_000)

    // 1. Seed a course question & answer via student session in course 2001
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}/community`)

    const box = page.locator('[data-tour="community-composer"]').filter({ visible: true })
    await expect(box).toBeVisible({ timeout: 20_000 })

    // Switch composer to Question if available, otherwise post a standard post and convert/seed question
    const questionBtn = box.getByRole('button', { name: /question/i })
    if (await questionBtn.isVisible().catch(() => false)) {
      await questionBtn.click()
    }
    const qText = `${MARK} How do closures work in JS?`
    await box.getByRole('textbox', { name: "What's on your mind?" }).fill(qText)
    await box.getByRole('button', { name: /^Post/ }).click()

    await expect.poll(
      async () => {
        const { data } = await admin()
          .from('community_posts')
          .select('id')
          .eq('tenant_id', CODE_ACADEMY_TENANT)
          .eq('content', qText)
        return data ?? []
      },
      { timeout: 20_000 }
    ).toHaveLength(1)

    const { data: qRows } = await admin()
      .from('community_posts')
      .select('id')
      .eq('tenant_id', CODE_ACADEMY_TENANT)
      .eq('content', qText)
    const questionId = qRows![0].id

    // Ensure post_type is 'question' for endorsement test
    await admin().from('community_posts').update({ post_type: 'question' }).eq('id', questionId)

    // Add a reply on the question
    const card = page.locator('div.rounded-xl', { hasText: qText }).last()
    await expect(card).toBeVisible({ timeout: 15_000 })
    await card.getByRole('button', { name: /comment|reply|answer/i }).first().click()
    const commentInput = card.getByRole('textbox').first()
    await expect(commentInput).toBeVisible({ timeout: 10_000 })
    const answerText = `${MARK} Closures retain lexical scope.`
    await commentInput.fill(answerText)
    const replySubmit = card.getByRole('button', { name: /reply|send/i }).last()
    await expect(replySubmit).toBeEnabled({ timeout: 10_000 })
    await replySubmit.click()

    await expect.poll(
      async () => {
        const { data } = await admin()
          .from('community_comments')
          .select('id')
          .eq('post_id', questionId)
          .eq('content', answerText)
        return data ?? []
      },
      { timeout: 20_000 }
    ).toHaveLength(1)

    // 2. Student cannot access admin moderation queue
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/community/moderation`)
    await expect(page).not.toHaveURL(/\/dashboard\/admin\/community\/moderation/, { timeout: 10_000 })

    // 3. Seed a pending flag on the post and test Admin Endorsement + Moderation Queue
    const { data: alice } = await admin()
      .from('community_posts')
      .select('author_id')
      .eq('id', questionId)
      .single()

    await admin().from('community_flags').insert({
      tenant_id: CODE_ACADEMY_TENANT,
      reporter_id: alice!.author_id,
      post_id: questionId,
      reason: `${MARK} moderation test report`,
      reason_category: 'inappropriate',
      status: 'pending',
    })

    await page.context().clearCookies()
    await loginAsAdmin(page)

    // Admin endorses the answer on teacher course community page
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/teacher/courses/${COURSE_ID}/community?post=${questionId}`)
    const endorseBtn = page.getByRole('button', { name: /Endorse Answer/i }).first()
    await expect(endorseBtn).toBeVisible({ timeout: 20_000 })
    await endorseBtn.click()
    await expect(page.getByText('Instructor Endorsed').first()).toBeVisible({ timeout: 15_000 })

    // Admin moderates the flagged post via Moderation Queue
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/admin/community/moderation`)
    await expect(page.getByText(`${MARK} moderation test report`)).toBeVisible({ timeout: 15_000 })
    const hideBtn = page.getByRole('button', { name: /Hide Content/i }).first()
    await expect(hideBtn).toBeVisible()
    await hideBtn.click()

    await expect.poll(
      async () => {
        const { data } = await admin()
          .from('community_posts')
          .select('is_hidden')
          .eq('id', questionId)
          .single()
        return data?.is_hidden
      },
      { timeout: 15_000 }
    ).toBe(true)
  })
})
