/**
 * Institutional Page Publishing Lifecycle & Versioning Unit Tests
 * Milestone 5 Slice 5.6 — White-Label Institutional Websites & Puck Visual Page Builder
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Data } from '@measured/puck'

type Row = Record<string, unknown>
type Call = { method: string; args: unknown[] }

const TEST_TENANT = '00000000-1111-1111-1111-000000000001'
const TEST_USER = '00000000-3333-3333-3333-000000000003'

let db: Record<string, Row[]> = {}
const auditEventsRecorded: unknown[] = []

function run(table: string, calls: Call[]): { data: unknown; error: null } {
  let rows = [...(db[table] ?? [])]
  let update: Row | null = null
  let insert: Row | null = null
  let single = false
  let orderCol: string | null = null
  let orderAsc = true

  for (const { method, args } of calls) {
    if (method === 'eq') {
      const [col, val] = args as [string, unknown]
      rows = rows.filter((r) => r[col] === val)
    } else if (method === 'in') {
      const [col, val] = args as [string, unknown[]]
      rows = rows.filter((r) => val.includes(r[col]))
    } else if (method === 'order') {
      const [col, opts] = args as [string, { ascending?: boolean } | undefined]
      orderCol = col
      orderAsc = opts?.ascending ?? true
    } else if (method === 'update') {
      update = args[0] as Row
    } else if (method === 'insert') {
      insert = args[0] as Row
    } else if (method === 'single' || method === 'maybeSingle') {
      single = true
    }
  }

  if (insert) {
    const row = {
      id: `id-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      page_id: insert.page_id ?? `page-${Date.now()}`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...insert,
    }
    db[table] = [...(db[table] ?? []), row]
    return { data: single ? row : [row], error: null }
  }

  if (update) {
    for (const r of rows) {
      Object.assign(r, update)
    }
    return { data: single ? (rows[0] ?? null) : rows, error: null }
  }

  if (orderCol) {
    rows.sort((a, b) => {
      const valA = (a[orderCol as string] as number | string) ?? 0
      const valB = (b[orderCol as string] as number | string) ?? 0
      if (valA < valB) return orderAsc ? -1 : 1
      if (valA > valB) return orderAsc ? 1 : -1
      return 0
    })
  }

  return { data: single ? (rows[0] ?? null) : rows, error: null }
}

function builder(table: string) {
  const calls: Call[] = []
  const proxy: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') {
          return (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
            Promise.resolve(run(table, calls)).then(res, rej)
        }
        return (...args: unknown[]) => {
          calls.push({ method: String(prop), args })
          return proxy
        }
      },
    }
  )
  return proxy
}

const mockAdmin = {
  from: (table: string) => builder(table),
  rpc: () => Promise.resolve({ data: { plan: 'enterprise' }, error: null }),
}

vi.mock('@/lib/supabase/admin', () => ({
  verifyAdminAccess: vi.fn(async () => undefined),
  createAdminClient: vi.fn(() => mockAdmin),
}))

vi.mock('@/lib/supabase/tenant', () => ({
  getCurrentTenantId: vi.fn(async () => TEST_TENANT),
  getCurrentUserId: vi.fn(async () => TEST_USER),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}))

vi.mock('@/lib/analytics/server', () => ({
  track: vi.fn(async () => undefined),
  safeAnalytics: vi.fn(async (cb: () => Promise<unknown>) => {
    try {
      await cb()
    } catch {}
  }),
}))

vi.mock('@/lib/audit/audit-service', () => ({
  recordEnterpriseAuditEvent: vi.fn(async (input: unknown) => {
    auditEventsRecorded.push(input)
    return input as unknown as Record<string, unknown>
  }),
}))

vi.mock('./landing-page-validation', () => ({
  validateLandingPuckData: vi.fn(async () => ({ ok: true, errors: [] })),
  summarizeValidationErrors: vi.fn(() => 'Validation error'),
}))

import {
  createLandingPage,
  updateLandingPage,
  publishLandingPage,
  deactivateLandingPage,
  rollbackPageVersion,
  getPageVersions,
} from '@/app/actions/admin/landing-pages'

const SAMPLE_PUCK_DRAFT: Data = {
  root: { props: { title: 'Draft SEO Title' } },
  content: [{ type: 'HeroBlock', props: { id: 'hero-1', title: 'Welcome to Draft' } }],
  zones: {},
}

const SAMPLE_PUCK_V2: Data = {
  root: { props: { title: 'V2 Updated SEO Title' } },
  content: [{ type: 'HeroBlock', props: { id: 'hero-1', title: 'Welcome to V2' } }],
  zones: {},
}

describe('Institutional Page Publishing Lifecycle & Versioning (Slice 5.6)', () => {
  beforeEach(() => {
    db = {
      landing_pages: [],
      institutional_page_versions: [],
    }
    auditEventsRecorded.length = 0
    vi.clearAllMocks()
  })

  it('creates a new page in draft mode without mutating published_data', async () => {
    const res = await createLandingPage('Academics Home', SAMPLE_PUCK_DRAFT, 'home')
    expect(res.success).toBe(true)
    if (!res.success) return

    expect(res.data.name).toBe('Academics Home')
    expect(res.data.slug).toBe('home')
    expect(res.data.page_type).toBe('homepage')
    expect(res.data.status).toBe('draft')
    expect(res.data.is_active).toBe(false)
    expect(res.data.draft_version).toBe(1)
    expect(res.data.published_version).toBeNull()
    expect(res.data.published_data).toBeNull()
    expect(res.data.puck_data).toEqual(SAMPLE_PUCK_DRAFT)

    // Tamper-evident audit event emitted
    expect(auditEventsRecorded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'landing_page.created',
          category: 'admin',
          resourceType: 'landing_page',
          resourceId: res.data.id,
        }),
      ])
    )
  })

  it('updates draft puck_data and increments draft_version without altering published_data', async () => {
    // 1. Initial creation
    const created = await createLandingPage('Course Catalog', SAMPLE_PUCK_DRAFT, 'courses')
    expect(created.success).toBe(true)
    if (!created.success) return
    const pageId = created.data.id

    // 2. Publish initial version
    const published = await publishLandingPage(pageId, 'Initial publication')
    expect(published.success).toBe(true)
    if (!published.success || !('data' in published) || !published.data) return
    expect(published.data.status).toBe('published')
    expect(published.data.published_version).toBe(1)
    expect(published.data.published_data).toEqual(SAMPLE_PUCK_DRAFT)

    // 3. Edit draft content
    const updated = await updateLandingPage(pageId, { puck_data: SAMPLE_PUCK_V2 })
    expect(updated.success).toBe(true)
    if (!updated.success || !('data' in updated) || !updated.data) return

    // Draft is updated to V2
    expect(updated.data.puck_data).toEqual(SAMPLE_PUCK_V2)
    expect(updated.data.draft_version).toBe(2)

    // CRITICAL SECURITY PROPERTY: published_data snapshot remains at V1!
    expect(updated.data.published_data).toEqual(SAMPLE_PUCK_DRAFT)
    expect(updated.data.published_version).toBe(1)

    // Verify row in DB reflects decoupled draft vs published state
    const dbRow = db.landing_pages.find((p) => p.page_id === pageId)
    expect(dbRow?.puck_data).toEqual(SAMPLE_PUCK_V2)
    expect(dbRow?.published_data).toEqual(SAMPLE_PUCK_DRAFT)
  })

  it('publishes updated draft, increments published_version, and records version snapshot', async () => {
    // 1. Setup page with draft V2
    const created = await createLandingPage('About Us', SAMPLE_PUCK_DRAFT, 'about')
    if (!created.success || !('data' in created) || !created.data) throw new Error('create failed')
    const pageId = created.data.id

    // 2. Publish V1
    const pub1 = await publishLandingPage(pageId, 'Version 1 launch')
    expect(pub1.success).toBe(true)
    if (!pub1.success || !('data' in pub1) || !pub1.data) return
    expect(pub1.data.published_version).toBe(1)

    // 3. Edit draft to V2 and publish V2
    await updateLandingPage(pageId, { puck_data: SAMPLE_PUCK_V2 })
    const pub2 = await publishLandingPage(pageId, 'Version 2 with updated faculty')
    expect(pub2.success).toBe(true)
    if (!pub2.success || !('data' in pub2) || !pub2.data) return

    expect(pub2.data.published_version).toBe(2)
    expect(pub2.data.published_data).toEqual(SAMPLE_PUCK_V2)

    // 4. Check historical snapshots in institutional_page_versions
    const versionsRes = await getPageVersions(pageId)
    expect(versionsRes.success).toBe(true)
    if (!versionsRes.success || !('data' in versionsRes) || !versionsRes.data) return
    expect(versionsRes.data).toHaveLength(2)
    expect(versionsRes.data[0].version).toBe(2)
    expect(versionsRes.data[0].change_summary).toBe('Version 2 with updated faculty')
    expect(versionsRes.data[1].version).toBe(1)
    expect(versionsRes.data[1].change_summary).toBe('Version 1 launch')

    // Audit logs verify both publications
    const pubEvents = auditEventsRecorded.filter((e: unknown) => (e as { action?: string })?.action === 'landing_page.published')
    expect(pubEvents).toHaveLength(2)
  })

  it('rolls back to a historical version and restores published content immediately', async () => {
    // 1. Setup page and publish V1 then V2
    const created = await createLandingPage('Engineering Portal', SAMPLE_PUCK_DRAFT, 'engineering')
    if (!created.success || !('data' in created) || !created.data) throw new Error('create failed')
    const pageId = created.data.id

    await publishLandingPage(pageId, 'V1 baseline')
    await updateLandingPage(pageId, { puck_data: SAMPLE_PUCK_V2 })
    await publishLandingPage(pageId, 'V2 breaking changes')

    // 2. Execute rollback to Version 1
    const rollbackRes = await rollbackPageVersion(pageId, 1)
    expect(rollbackRes.success).toBe(true)
    if (!rollbackRes.success || !('data' in rollbackRes) || !rollbackRes.data) return

    // Restores content from Version 1
    expect(rollbackRes.data.published_data).toEqual(SAMPLE_PUCK_DRAFT)
    expect(rollbackRes.data.puck_data).toEqual(SAMPLE_PUCK_DRAFT)
    expect(rollbackRes.data.published_version).toBe(3) // Version 3 is the rollback snapshot

    // Historical version records reflect the rollback event
    const versionsRes = await getPageVersions(pageId)
    expect(versionsRes.success).toBe(true)
    if (!versionsRes.success || !('data' in versionsRes) || !versionsRes.data) return
    expect(versionsRes.data).toHaveLength(3)
    expect(versionsRes.data[0].version).toBe(3)
    expect(versionsRes.data[0].change_summary).toBe('Rollback to version 1')

    // Audit event for rollback recorded
    expect(auditEventsRecorded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'landing_page.rolled_back',
          category: 'admin',
          details: expect.objectContaining({ target_version: 1, new_version: 3 }),
        }),
      ])
    )
  })

  it('enforces optimistic concurrency control (CAS) on conflicting saves', async () => {
    const created = await createLandingPage('Admissions', SAMPLE_PUCK_DRAFT, 'admissions')
    if (!created.success || !('data' in created) || !created.data) throw new Error('create failed')
    const pageId = created.data.id
    const originalUpdatedAt = created.data.updated_at

    // Simulate concurrent modification by another administrator
    const dbRow = db.landing_pages.find((p) => p.page_id === pageId)
    if (dbRow) dbRow.updated_at = '2026-11-23T12:00:00.000Z'

    // Save with stale expectedUpdatedAt should be rejected with conflict
    const conflictRes = await updateLandingPage(
      pageId,
      { puck_data: SAMPLE_PUCK_V2 },
      { expectedUpdatedAt: originalUpdatedAt }
    )

    expect(conflictRes.success).toBe(false)
    if (conflictRes.success) return
    expect(conflictRes.code).toBe('conflict')
  })

  it('enforces monotonic revision CAS on conflicting draft versions', async () => {
    const created = await createLandingPage('Research Hub', SAMPLE_PUCK_DRAFT, 'research')
    if (!created.success || !('data' in created) || !created.data) throw new Error('create failed')
    const pageId = created.data.id

    // First admin saves revision 1 -> becomes revision 2
    const firstSave = await updateLandingPage(
      pageId,
      { puck_data: SAMPLE_PUCK_V2 },
      { expectedDraftVersion: 1 }
    )
    expect(firstSave.success).toBe(true)
    if (!firstSave.success || !('data' in firstSave) || !firstSave.data) return
    expect(firstSave.data.draft_version).toBe(2)

    // Second admin tries to save with stale expectedDraftVersion 1 (even if updated_at was omitted)
    const secondSave = await updateLandingPage(
      pageId,
      { puck_data: SAMPLE_PUCK_DRAFT },
      { expectedDraftVersion: 1 }
    )
    expect(secondSave.success).toBe(false)
    if (secondSave.success) return
    expect(secondSave.code).toBe('conflict')
  })

  it('unpublishes a page and emits unpublish audit event', async () => {
    const created = await createLandingPage('Events', SAMPLE_PUCK_DRAFT, 'events')
    if (!created.success) throw new Error('create failed')
    const pageId = created.data.id

    await publishLandingPage(pageId)
    const unpubRes = await deactivateLandingPage(pageId)
    expect(unpubRes.success).toBe(true)

    const dbRow = db.landing_pages.find((p) => p.page_id === pageId)
    expect(dbRow?.is_published).toBe(false)

    expect(auditEventsRecorded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'landing_page.unpublished',
          category: 'admin',
          resourceId: pageId,
        }),
      ])
    )
  })
})
