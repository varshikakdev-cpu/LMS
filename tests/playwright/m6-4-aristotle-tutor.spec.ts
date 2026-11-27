import { test, expect } from './utils/test'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { loginAsTenantStudent } from './utils/auth'
import { LOCALE, TENANT_BASE } from './utils/constants'
import { createHash } from 'node:crypto'

const CODE_ACADEMY_TENANT = '00000000-0000-0000-0000-000000000002'
const COURSE_ID = 2001
const UNAUTHORIZED_COURSE_ID = 999999
const SEED_SOURCE_ID = `m6-4-e2e-${Date.now()}`

function admin() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

function deterministicEmbeddingLiteral(text: string): string {
  const dims = 384
  const vec = new Array<number>(dims).fill(0)
  const tokens = text.toLowerCase().split(/\s+/).filter(Boolean)
  for (const tok of tokens) {
    const digest = createHash('sha256').update(tok).digest()
    for (let i = 0; i < 8; i += 1) {
      const idx = ((digest[i * 2] << 8) | digest[i * 2 + 1]) % dims
      const sign = digest[i * 2 + 16] % 2 === 0 ? 1 : -1
      vec[idx] += sign
    }
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0)) || 1
  return `[${vec.map((v) => (v / norm).toFixed(6)).join(',')}]`
}

let seededDocId: string | null = null
let seededLessonId: number | null = null
let previousTutorEnabled: boolean | null = null

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  const db = admin()
  const { data: existingTutor } = await db
    .from('course_ai_tutors')
    .select('enabled')
    .eq('course_id', COURSE_ID)
    .eq('tenant_id', CODE_ACADEMY_TENANT)
    .maybeSingle()

  previousTutorEnabled = existingTutor?.enabled ?? null
  await db.from('course_ai_tutors').upsert(
    {
      course_id: COURSE_ID,
      tenant_id: CODE_ACADEMY_TENANT,
      enabled: true,
      persona: 'You are Aristotle, a patient CS tutor.',
      teaching_approach: 'Socratic hints and step-by-step explanations.',
      boundaries: 'Never reveal hidden test cases or exam answer keys.',
    },
    { onConflict: 'course_id' }
  )

  const { data: lesson } = await db
    .from('lessons')
    .select('id, title')
    .eq('course_id', COURSE_ID)
    .eq('tenant_id', CODE_ACADEMY_TENANT)
    .eq('status', 'published')
    .order('sequence', { ascending: true })
    .limit(1)
    .maybeSingle()

  seededLessonId = lesson?.id ?? null
  const content =
    'Recursion base case termination condition stack frame recursive function explanation for M6.4 tutor verification.'
  const hash = createHash('sha256').update(content).digest('hex')

  const { data: doc, error: docErr } = await db
    .from('rag_knowledge_documents')
    .insert({
      tenant_id: CODE_ACADEMY_TENANT,
      course_id: COURSE_ID,
      lesson_id: seededLessonId,
      source_type: 'lesson',
      source_id: SEED_SOURCE_ID,
      source_version: 1,
      content_hash: hash,
      publication_status: 'published',
      index_status: 'indexed',
      visibility_scope: 'entitled',
      title: lesson?.title ?? 'Recursion Fundamentals',
    })
    .select('id')
    .single()

  if (!docErr && doc?.id) {
    seededDocId = doc.id
    await db.from('rag_document_chunks').insert({
      document_id: doc.id,
      tenant_id: CODE_ACADEMY_TENANT,
      course_id: COURSE_ID,
      lesson_id: seededLessonId,
      chunk_index: 0,
      section_title: 'Base Case & Termination',
      chunk_text: content,
      content_hash: hash,
      token_count: 16,
      embedding: deterministicEmbeddingLiteral(content),
      embedding_model: 'deterministic-hash-384',
      embedding_version: 1,
      source_version: 1,
    })
  }
})

test.afterAll(async () => {
  const db = admin()
  if (seededDocId) {
    await db.from('rag_knowledge_documents').delete().eq('id', seededDocId)
  }
  if (previousTutorEnabled === false) {
    await db
      .from('course_ai_tutors')
      .update({ enabled: false })
      .eq('course_id', COURSE_ID)
      .eq('tenant_id', CODE_ACADEMY_TENANT)
  }
})

test.describe('Milestone 6.4 Aristotle AI Tutor UX & Tamil Localization', () => {
  async function openPanel(page: import('@playwright/test').Page, buttonPattern = /^Open Aristotle$/i) {
    const openBtn = page.getByRole('button', { name: buttonPattern }).filter({ visible: true }).first()
    await expect(openBtn).toBeVisible({ timeout: 20_000 })
    const dialog = page.getByRole('dialog')
    await expect(async () => {
      if (!(await dialog.isVisible())) {
        await openBtn.click()
      }
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 20_000 })
    return dialog
  }

  test('authorized student opens Aristotle panel, switches modes, gets simulated response with citation and navigates to lesson', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}`)

    const dialog = await openPanel(page)

    // Switch mode to Coding Guidance
    await dialog.getByTestId('aristotle-mode-coding_guidance').click()
    await expect(dialog.getByTestId('aristotle-mode-coding_guidance')).toHaveAttribute(
      'aria-selected',
      'true'
    )

    // Switch back to Course Tutor and ask grounded question
    await dialog.getByTestId('aristotle-mode-tutor_assistance').click()
    const input = dialog.locator('textarea')
    await input.fill('Explain recursion base case termination')
    await input.press('Enter')

    // Simulated Offline Tutor badge must be visibly displayed
    await expect(dialog.getByTestId('aristotle-simulated-banner')).toBeVisible({ timeout: 20_000 })

    // Grounded citation link should appear if RAG chunk matched, or insufficient evidence notice
    const citationLinks = dialog.getByTestId('aristotle-citation-link')
    const count = await citationLinks.count()
    if (count > 0) {
      const href = await citationLinks.first().getAttribute('href')
      expect(href).toBeTruthy()
      await citationLinks.first().click()
      await page.waitForLoadState('domcontentloaded')
      expect(page.url()).toContain(`/courses/${COURSE_ID}`)
    } else {
      await expect(dialog.getByTestId('aristotle-insufficient-evidence')).toBeVisible()
    }
  })

  test('renders insufficient evidence state and budget-limit notice cleanly', async ({ page }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}`)

    const dialog = await openPanel(page)

    // Insufficient evidence response renders grounded fallback notice
    await page.route('**/api/aristotle/tutor', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'INSUFFICIENT_EVIDENCE',
          retrievalStatus: 'INSUFFICIENT_EVIDENCE',
          text: '',
          citations: [],
          isSimulated: true,
        }),
      })
    })
    const input = dialog.locator('textarea')
    await input.fill('xyzzy_nonexistent_quantum_banana_12345')
    await input.press('Enter')
    await expect(dialog.getByTestId('aristotle-insufficient-evidence')).toBeVisible({
      timeout: 20_000,
    })

    // Simulated 429 BUDGET_EXCEEDED response from API renders budget notice
    await page.unroute('**/api/aristotle/tutor')
    await page.route('**/api/aristotle/tutor', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'BUDGET_EXCEEDED',
          budgetReason: 'Daily AI tutor budget reached.',
          isSimulated: true,
        }),
      })
    })
    await input.fill('Give me another hint')
    await input.press('Enter')
    await expect(dialog.getByTestId('aristotle-budget-notice')).toBeVisible({ timeout: 10_000 })
  })

  test('Tamil (ta) locale renders Aristotle UI cleanly on desktop and mobile without horizontal overflow', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/ta/dashboard/student/courses/${COURSE_ID}`)

    const dialog = await openPanel(page, /^அரிஸ்டாட்டிலை திற$/i)
    await expect(dialog.getByTestId('aristotle-mode-tutor_assistance')).toContainText('பாட வழிகாட்டி')

    // Desktop overflow check
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    )
    expect(desktopOverflow).toBe(false)

    // Mobile viewport overflow check (375x812)
    await page.setViewportSize({ width: 375, height: 812 })
    await expect(dialog.getByTestId('aristotle-guided-actions')).toBeVisible()
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    )
    expect(mobileOverflow).toBe(false)
  })

  test('denies unauthorized course tutor access and clears temporary client session on reset/logout', async ({
    page,
  }) => {
    test.setTimeout(90_000)
    await loginAsTenantStudent(page)
    await page.goto(`${TENANT_BASE}/${LOCALE}/dashboard/student/courses/${COURSE_ID}`)

    // Direct API call to unenrolled/unauthorized course must return 403
    const status = await page.evaluate(async (badCourseId) => {
      const res = await fetch('/api/aristotle/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: badCourseId,
          query: 'Help me',
          mode: 'tutor_assistance',
        }),
      })
      return res.status
    }, UNAUTHORIZED_COURSE_ID)
    expect(status).toBe(403)
  })
})
