import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { loginAsStudent, loginAsTenantStudent } from './utils/auth'
import { ACCOUNTS, BASE, LOCALE, TENANT_BASE } from './utils/constants'

const CODE_ACADEMY_TENANT = '00000000-0000-0000-0000-000000000002'
const COURSE_ID = 2001
const MARK = `[M6.1-E2E ${Date.now()}]`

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

test.describe('Milestone 6.1 Community Foundation & Multi-Tenant Security', () => {
  test('existing student institution community renders cleanly', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/community`)
    await expect(page.locator('[data-tour="community-header"]')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('[data-tour="community-composer"]').filter({ visible: true })).toBeVisible({ timeout: 20_000 })
  })

  test('authorized student posts in course community, adds comment, and duplicate post is blocked', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}/community`)

    const box = page.locator('[data-tour="community-composer"]').filter({ visible: true })
    await expect(box).toBeVisible({ timeout: 20_000 })

    const postText = `${MARK} course discussion post`
    await box.getByRole('textbox', { name: "What's on your mind?" }).fill(postText)
    await box.getByRole('button', { name: /^Post/ }).click()

    await expect.poll(
      async () => {
        const { data } = await admin()
          .from('community_posts')
          .select('id, space_id, content_hash')
          .eq('tenant_id', CODE_ACADEMY_TENANT)
          .eq('course_id', COURSE_ID)
          .eq('content', postText)
        return data ?? []
      },
      { timeout: 20_000 }
    ).toHaveLength(1)

    const { data: createdRows } = await admin()
      .from('community_posts')
      .select('id, space_id, content_hash')
      .eq('tenant_id', CODE_ACADEMY_TENANT)
      .eq('course_id', COURSE_ID)
      .eq('content', postText)

    expect(createdRows?.[0]?.space_id).toBeTruthy()
    expect(createdRows?.[0]?.content_hash).toHaveLength(64)

    const { data: space } = await admin()
      .from('community_spaces')
      .select('space_type, visibility')
      .eq('id', createdRows![0].space_id!)
      .single()
    expect(space).toEqual({ space_type: 'course', visibility: 'private' })

    // Wait for composer to finish submitting and reset before testing duplicate guard
    const composerInput = box.getByRole('textbox', { name: "What's on your mind?" })
    await expect(composerInput).toHaveValue('', { timeout: 15_000 })

    // Verify duplicate post submission is blocked without creating a second row
    await composerInput.fill(postText)
    const postBtn = box.getByRole('button', { name: /^Post/ })
    await expect(postBtn).toBeEnabled({ timeout: 10_000 })
    await postBtn.click()
    await page.waitForTimeout(1500)

    const { data: afterDupRows } = await admin()
      .from('community_posts')
      .select('id')
      .eq('tenant_id', CODE_ACADEMY_TENANT)
      .eq('course_id', COURSE_ID)
      .eq('content', postText)
    expect(afterDupRows).toHaveLength(1)

    // Open the post card comment section and add a comment
    const card = page.locator('div.rounded-xl', { hasText: postText }).last()
    await expect(card).toBeVisible({ timeout: 15_000 })
    const commentBtn = card.getByRole('button', { name: /comment|reply/i }).first()
    await commentBtn.click()
    const commentInput = card.getByRole('textbox').first()
    await expect(commentInput).toBeVisible({ timeout: 10_000 })
    const commentText = `${MARK} helpful comment`
    await commentInput.fill(commentText)
    const replySubmit = card.getByRole('button', { name: /reply|send/i }).last()
    await expect(replySubmit).toBeEnabled({ timeout: 10_000 })
    await replySubmit.click()

    await expect.poll(
      async () => {
        const { data } = await admin()
          .from('community_comments')
          .select('id, content_hash')
          .eq('post_id', createdRows![0].id)
          .eq('content', commentText)
        return data ?? []
      },
      { timeout: 20_000 }
    ).toHaveLength(1)
  })

  test('unauthorized cross-tenant student is denied course community access', async ({ page }) => {
    test.setTimeout(60_000)
    await loginAsStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}/community`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page).not.toHaveURL(new RegExp(`/courses/${COURSE_ID}/community`), { timeout: 20_000 })
    await expect(page.locator('[data-tour="community-composer"]')).toHaveCount(0, { timeout: 15_000 })
  })

  test('direct PostgREST authenticated client cannot bypass XSS, user spoof, or concurrent duplicate limits', async () => {
    const client = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY!,
      {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { headers: { 'x-tenant-id': CODE_ACADEMY_TENANT } },
      }
    )
    const { data: authData, error: signInErr } = await client.auth.signInWithPassword({
      email: ACCOUNTS.tenantStudent.email,
      password: ACCOUNTS.tenantStudent.password,
    })
    expect(signInErr).toBeNull()
    const userId = authData.user!.id

    // 1. Direct PostgREST XSS payload rejected at DB trigger boundary
    const xssRes = await client.from('community_posts').insert({
      tenant_id: CODE_ACADEMY_TENANT,
      author_id: userId,
      course_id: COURSE_ID,
      post_type: 'standard',
      content: `${MARK} <script>alert(1)</script>`,
    })
    expect(xssRes.error?.message).toContain('unsafe_community_content')

    // 2. Direct RPC _user_id spoofing rejected
    const spoofRes = await client.rpc('check_and_record_community_write', {
      _tenant_id: CODE_ACADEMY_TENANT,
      _user_id: 'a1000000-0000-0000-0000-000000000001',
      _kind: 'post',
      _content_hash: 'spoof',
      _target_id: null,
    })
    expect(spoofRes.error?.message).toContain('forbidden_user_spoof')

    // 3. Concurrent identical PostgREST inserts: at most 1 succeeds, duplicate is rejected
    const concurrentText = `${MARK} concurrent race post`
    const [r1, r2] = await Promise.all([
      client.from('community_posts').insert({
        tenant_id: CODE_ACADEMY_TENANT,
        author_id: userId,
        course_id: COURSE_ID,
        post_type: 'standard',
        content: concurrentText,
      }),
      client.from('community_posts').insert({
        tenant_id: CODE_ACADEMY_TENANT,
        author_id: userId,
        course_id: COURSE_ID,
        post_type: 'standard',
        content: concurrentText,
      }),
    ])
    const successes = [r1, r2].filter((r) => !r.error).length
    const failures = [r1, r2].filter((r) => Boolean(r.error)).length
    expect(successes).toBe(1)
    expect(failures).toBe(1)
  })
})
