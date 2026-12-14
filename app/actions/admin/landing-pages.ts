'use server'

import { revalidatePath } from 'next/cache'
import { verifyAdminAccess, createAdminClient, type ActionResult } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'
import { ANALYTICS_EVENTS } from '@/lib/analytics/events'
import { track, safeAnalytics } from '@/lib/analytics/server'
import { recordEnterpriseAuditEvent } from '@/lib/audit/audit-service'
import type { Data } from '@measured/puck'
import { summarizeValidationErrors, validateLandingPuckData } from './landing-page-validation'

// ─── Types ───────────────────────────────────────────────────────────────────

/**
 * The result of a write that carries `puck_data`. `conflict`: the page was saved elsewhere
 * (another tab, an MCP agent) after `expectedUpdatedAt`; `invalid`: the save-path validation
 * refused the page (`details` lists every problem).
 */
export type SaveLandingPageResult =
  | { success: true; data: LandingPage }
  | { success: false; error: string; code?: 'conflict' | 'invalid' | 'not_found'; details?: string[] }

export interface LandingPage {
  id: string        // mapped from page_id
  tenant_id: string
  name: string      // mapped from title
  slug: string
  page_type: 'homepage' | 'about' | 'courses' | 'contact' | 'faq' | 'custom'
  puck_data: Data   // current draft data
  published_data: Data | null // immutable snapshot rendered publicly
  is_active: boolean // mapped from is_published
  status: 'draft' | 'published' // derived from is_published
  draft_version: number
  published_version: number | null
  published_at: string | null
  published_by: string | null
  schema_version: number
  created_at: string
  updated_at: string
}

export interface InstitutionalPageVersion {
  id: string
  page_id: string
  tenant_id: string
  version: number
  puck_data: Data
  change_summary: string | null
  published_by: string | null
  created_at: string
}

export interface LandingPageTemplate {
  id: string
  name: string
  description: string
  category: string
  puck_data: Data
  is_active: boolean
  sort_order: number
}

// ─── Row mapping ─────────────────────────────────────────────────────────────

/** Map a DB row to our LandingPage interface with full draft/published separation */
function mapRow(row: Record<string, unknown>): LandingPage {
  return {
    id: row.page_id as string,
    tenant_id: row.tenant_id as string,
    name: row.title as string,
    slug: row.slug as string,
    page_type: (row.page_type as LandingPage['page_type']) || (row.slug === 'home' ? 'homepage' : 'custom'),
    puck_data: row.puck_data as Data,
    published_data: (row.published_data as Data) || null,
    is_active: row.is_published as boolean,
    status: (row.is_published as boolean) ? 'published' : 'draft',
    draft_version: typeof row.draft_version === 'number' ? row.draft_version : 1,
    published_version: typeof row.published_version === 'number' ? row.published_version : null,
    published_at: (row.published_at as string) || null,
    published_by: (row.published_by as string) || null,
    schema_version: typeof row.schema_version === 'number' ? row.schema_version : 1,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  }
}

// ─── Validation helpers ──────────────────────────────────────────────────────

const MAX_NAME_LENGTH = 255
const MAX_SLUG_LENGTH = 100
const RESERVED_SLUGS = ['api', 'dashboard', 'admin', 'auth', 'login', 'signup', 'register']

function sanitizeSlug(raw: string | undefined): string {
  const slug = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
  return slug || 'home'
}

function validateName(name: string): string | null {
  if (!name?.trim()) return 'Page name is required'
  if (name.trim().length > MAX_NAME_LENGTH) return `Page name must be under ${MAX_NAME_LENGTH} characters`
  return null
}

function validateSlug(slug: string): string | null {
  if (RESERVED_SLUGS.includes(slug)) return `"${slug}" is a reserved path and cannot be used as a slug`
  return null
}

// Free plan gets the builder but is capped at one page. The client hides the
// create/duplicate buttons at the cap (landing-pages-client.tsx) — this is the
// server-side enforcement so the actions can't be called directly around it.
const FREE_PLAN_PAGE_LIMIT = 1

async function checkFreePlanPageLimit(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string
): Promise<string | null> {
  const { data: planResult } = await adminClient.rpc('get_plan_features', { _tenant_id: tenantId })
  const plan = (planResult as { plan?: string } | null)?.plan ?? 'free'
  if (plan !== 'free') return null

  const { count } = await adminClient
    .from('landing_pages')
    .select('page_id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
  if ((count ?? 0) >= FREE_PLAN_PAGE_LIMIT) {
    return 'The free plan includes 1 landing page. Upgrade your plan to create more pages.'
  }
  return null
}

function friendlyDbError(err: unknown): string {
  const msg = err instanceof Error
    ? err.message
    : typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message: unknown }).message)
      : String(err)
  if (msg.includes('unique') || msg.includes('duplicate')) {
    return 'A page with this slug already exists. Please choose a different slug.'
  }
  return msg
}

// ─── Default Puck data ──────────────────────────────────────────────────────

const DEFAULT_PUCK_DATA: Data = {
  root: { props: {} },
  content: [],
  zones: {},
}

// ─── Read ─────────────────────────────────────────────────────────────────────

export async function getLandingPages(tenantId: string): Promise<ActionResult<LandingPage[]>> {
  try {
    await verifyAdminAccess()
    const adminClient = createAdminClient()
    const { data, error } = await adminClient
      .from('landing_pages')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
    if (error) throw error
    return { success: true, data: (data ?? []).map(mapRow) }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) } as ActionResult<LandingPage[]>
  }
}

export async function getLandingPage(id: string): Promise<ActionResult<LandingPage>> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()
    const { data, error } = await adminClient
      .from('landing_pages')
      .select('*')
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
      .single()
    if (error) throw error
    return { success: true, data: mapRow(data) }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) } as ActionResult<LandingPage>
  }
}

export async function getTemplates(): Promise<ActionResult<LandingPageTemplate[]>> {
  try {
    const adminClient = createAdminClient()
    const { data, error } = await adminClient
      .from('landing_page_templates')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
    if (error) throw error
    return { success: true, data: (data ?? []) as LandingPageTemplate[] }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) } as ActionResult<LandingPageTemplate[]>
  }
}

// ─── Analytics ───────────────────────────────────────────────────────────────

/**
 * `landing_page_published`, emitted from ONE place because two actions write
 * `is_published: true` — `publishLandingPage` and `activateLandingPage`.
 *
 * Both callers pass the page's prior `is_published`, and this fires only on
 * false → true. Re-publishing an already-live page (the Puck editor's save →
 * publish path does exactly that) is not a new publish, and counting it twice
 * would double the Loop B numerator for the schools that iterate most.
 */
async function trackLandingPagePublished(input: {
  tenantId: string
  page: Record<string, unknown>
  wasPublished: boolean
  via: 'publish' | 'activate'
}): Promise<void> {
  if (input.wasPublished) return

  // Wrapped: `getCurrentUserId()` is evaluated as an ARGUMENT, so it runs
  // before `track()`'s own guard could catch anything it throws — and both
  // callers await this after the page is already live.
  return safeAnalytics(async () => {
    const puckData = input.page.puck_data as Data | undefined
    await track(
      ANALYTICS_EVENTS.LANDING_PAGE_PUBLISHED,
      {
        page_id: input.page.page_id as string,
        slug: input.page.slug as string,
        block_count: Array.isArray(puckData?.content) ? puckData.content.length : 0,
        via: input.via,
      },
      {
        userId: await getCurrentUserId(),
        tenantId: input.tenantId,
        role: 'admin',
      }
    )
  }, 'landing_page_published')
}

// ─── Write ────────────────────────────────────────────────────────────────────

export async function createLandingPage(
  name: string,
  puckData?: Data,
  slug?: string
): Promise<SaveLandingPageResult> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    const nameError = validateName(name)
    if (nameError) return { success: false, error: nameError }

    const pageSlug = sanitizeSlug(slug)
    const slugError = validateSlug(pageSlug)
    if (slugError) return { success: false, error: slugError }

    const page = puckData ?? DEFAULT_PUCK_DATA
    const check = await validateLandingPuckData(adminClient, tenantId, page)
    if (!check.ok) {
      return { success: false, error: summarizeValidationErrors(check.errors), code: 'invalid', details: check.errors }
    }

    const limitError = await checkFreePlanPageLimit(adminClient, tenantId)
    if (limitError) return { success: false, error: limitError }

    const pageType: LandingPage['page_type'] = pageSlug === 'home' ? 'homepage' : 'custom'

    const { data, error } = await adminClient
      .from('landing_pages')
      .insert({
        tenant_id: tenantId,
        title: name.trim().slice(0, MAX_NAME_LENGTH),
        slug: pageSlug,
        page_type: pageType,
        puck_data: page,
        published_data: null,
        draft_version: 1,
        published_version: null,
        schema_version: 1,
        is_published: false,
      })
      .select()
      .single()
    if (error) throw error

    const userId = await getCurrentUserId().catch(() => null)
    safeAnalytics(async () => {
      await recordEnterpriseAuditEvent({
        tenantId,
        category: 'admin',
        action: 'landing_page.created',
        actorId: userId,
        actorType: 'admin',
        resourceType: 'landing_page',
        resourceId: data.page_id,
        outcome: 'success',
        details: { title: name, slug: pageSlug, page_type: pageType },
      })
    }, 'landing_page_created_audit')

    revalidatePath('/[locale]/dashboard/admin/landing-page', 'page')
    return { success: true, data: mapRow(data) }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) }
  }
}

export interface UpdateLandingPageOptions {
  /**
   * Compare-and-swap (critique F4): the `updated_at` the caller last saw. The write only lands
   * when the row still has it, so an MCP agent or another tab can't be silently overwritten.
   * `null`/omitted writes unconditionally (the editor's explicit "Overwrite").
   */
  expectedUpdatedAt?: string | null
  /**
   * Monotonic draft revision CAS: guarantees strict sequence ordering across concurrent
   * write operations even under identical sub-second timestamps.
   */
  expectedDraftVersion?: number | null
}

export async function updateLandingPage(
  id: string,
  updates: { name?: string; slug?: string; puck_data?: Data },
  options: UpdateLandingPageOptions = {}
): Promise<SaveLandingPageResult> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    if (updates.name !== undefined) {
      const nameError = validateName(updates.name)
      if (nameError) return { success: false, error: nameError }
    }

    // Verify ownership and fetch current draft version
    const { data: existing } = await adminClient
      .from('landing_pages')
      .select('tenant_id, draft_version, slug, is_published, published_version')
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (!existing || existing.tenant_id !== tenantId) throw new Error('Access denied')

    const sanitized: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (updates.name) {
      sanitized.title = updates.name.trim().slice(0, MAX_NAME_LENGTH)
    }
    if (updates.slug) {
      const pageSlug = sanitizeSlug(updates.slug)
      const slugError = validateSlug(pageSlug)
      if (slugError) return { success: false, error: slugError }
      sanitized.slug = pageSlug
    }
    if (updates.puck_data !== undefined) {
      // The security boundary for AI- and hand-edited pages alike (critique C1).
      const check = await validateLandingPuckData(adminClient, tenantId, updates.puck_data)
      if (!check.ok) {
        return { success: false, error: summarizeValidationErrors(check.errors), code: 'invalid', details: check.errors }
      }
      // Draft saves write strictly to puck_data and increment draft_version.
      // published_data is NEVER mutated here.
      sanitized.puck_data = updates.puck_data
      sanitized.draft_version = (existing.draft_version ?? 1) + 1
    }

    let query = adminClient
      .from('landing_pages')
      .update(sanitized)
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
    if (options.expectedUpdatedAt) query = query.eq('updated_at', options.expectedUpdatedAt)
    if (options.expectedDraftVersion !== undefined && options.expectedDraftVersion !== null) {
      query = query.eq('draft_version', options.expectedDraftVersion)
    }
    const { data, error } = await query.select()
    if (error) throw error
    // No row back = the CAS predicate missed (or the page vanished): never report success.
    const row = Array.isArray(data) ? data[0] : null
    if (!row) {
      const isCasCheck = Boolean(options.expectedUpdatedAt || options.expectedDraftVersion != null)
      return isCasCheck
        ? { success: false, error: 'This page was changed somewhere else after you opened it.', code: 'conflict' }
        : { success: false, error: 'Landing page not found', code: 'not_found' }
    }

    if (updates.puck_data !== undefined) {
      const userId = await getCurrentUserId().catch(() => null)
      safeAnalytics(async () => {
        await recordEnterpriseAuditEvent({
          tenantId,
          category: 'admin',
          action: 'landing_page.updated',
          actorId: userId,
          actorType: 'admin',
          resourceType: 'landing_page',
          resourceId: id,
          outcome: 'success',
          details: {
            draft_version: sanitized.draft_version,
            slug: existing.slug,
          },
        })
      }, 'landing_page_updated_audit')
    }

    revalidatePath('/[locale]/dashboard/admin/landing-page', 'page')
    return { success: true, data: mapRow(row) }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) }
  }
}

export async function publishLandingPage(
  id: string,
  changeSummary?: string
): Promise<ActionResult<LandingPage>> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    const { data: existing } = await adminClient
      .from('landing_pages')
      .select('tenant_id, slug, is_published, puck_data, published_version, draft_version')
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
      .single()
    if (!existing || existing.tenant_id !== tenantId) throw new Error('Access denied')

    const now = new Date().toISOString()
    const userId = await getCurrentUserId().catch(() => null)
    const newVersion = (existing.published_version ?? 0) + 1
    const summary = changeSummary?.trim() || `Publication version ${newVersion}`

    // 1. Update landing_pages: copy puck_data snapshot to published_data, set is_published = true
    const { data, error } = await adminClient
      .from('landing_pages')
      .update({
        is_published: true,
        published_data: existing.puck_data,
        published_version: newVersion,
        published_at: now,
        published_by: userId,
        updated_at: now,
      })
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
      .select()
      .single()
    if (error) throw error

    // 2. Insert immutable historical snapshot into institutional_page_versions
    const { error: versionError } = await adminClient
      .from('institutional_page_versions')
      .insert({
        page_id: id,
        tenant_id: tenantId,
        version: newVersion,
        puck_data: existing.puck_data,
        change_summary: summary,
        published_by: userId,
        created_at: now,
      })
    if (versionError) {
      console.error('[publishLandingPage] Failed to record page version snapshot:', versionError)
    }

    // 3. Emit analytics and tamper-evident enterprise audit log
    await trackLandingPagePublished({
      tenantId,
      page: data,
      wasPublished: existing.is_published,
      via: 'publish',
    })

    safeAnalytics(async () => {
      await recordEnterpriseAuditEvent({
        tenantId,
        category: 'admin',
        action: 'landing_page.published',
        actorId: userId,
        actorType: 'admin',
        resourceType: 'landing_page',
        resourceId: id,
        outcome: 'success',
        details: {
          slug: existing.slug,
          version: newVersion,
          summary,
        },
      })
    }, 'landing_page_published_audit')

    revalidatePath('/[locale]/dashboard/admin/landing-page', 'page')
    revalidatePath('/[locale]', 'page')
    if (existing.slug !== 'home') {
      revalidatePath(`/[locale]/p/${existing.slug}`, 'page')
    }
    return { success: true, data: mapRow(data) }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) } as ActionResult<LandingPage>
  }
}

export async function activateLandingPage(id: string): Promise<ActionResult<LandingPage>> {
  return publishLandingPage(id, 'Page activated')
}

export async function deactivateLandingPage(id: string): Promise<ActionResult> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    const { data: existing } = await adminClient
      .from('landing_pages')
      .select('tenant_id, slug')
      .eq('page_id', id)
      .single()
    if (!existing || existing.tenant_id !== tenantId) throw new Error('Access denied')

    const now = new Date().toISOString()
    const { error } = await adminClient
      .from('landing_pages')
      .update({ is_published: false, updated_at: now })
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
    if (error) throw error

    const userId = await getCurrentUserId().catch(() => null)
    safeAnalytics(async () => {
      await recordEnterpriseAuditEvent({
        tenantId,
        category: 'admin',
        action: 'landing_page.unpublished',
        actorId: userId,
        actorType: 'admin',
        resourceType: 'landing_page',
        resourceId: id,
        outcome: 'success',
        details: { slug: existing.slug },
      })
    }, 'landing_page_unpublished_audit')

    revalidatePath('/[locale]/dashboard/admin/landing-page', 'page')
    revalidatePath('/[locale]', 'page')
    if (existing.slug !== 'home') {
      revalidatePath(`/[locale]/p/${existing.slug}`, 'page')
    }
    return { success: true }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) }
  }
}

export async function unpublishLandingPage(id: string): Promise<ActionResult> {
  return deactivateLandingPage(id)
}

export async function rollbackPageVersion(
  pageId: string,
  targetVersion: number
): Promise<ActionResult<LandingPage>> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    // 1. Verify target version exists for this tenant and page
    const { data: targetRecord, error: fetchErr } = await adminClient
      .from('institutional_page_versions')
      .select('*')
      .eq('page_id', pageId)
      .eq('tenant_id', tenantId)
      .eq('version', targetVersion)
      .maybeSingle()

    if (fetchErr || !targetRecord) {
      return { success: false, error: `Page version ${targetVersion} not found.` } as ActionResult<LandingPage>
    }

    const { data: existingPage, error: pageErr } = await adminClient
      .from('landing_pages')
      .select('published_version, draft_version, slug')
      .eq('page_id', pageId)
      .eq('tenant_id', tenantId)
      .single()

    if (pageErr || !existingPage) {
      return { success: false, error: 'Landing page not found.' } as ActionResult<LandingPage>
    }

    const now = new Date().toISOString()
    const userId = await getCurrentUserId().catch(() => null)
    const newPublishedVersion = (existingPage.published_version ?? 0) + 1
    const newDraftVersion = (existingPage.draft_version ?? 1) + 1
    const rollbackSummary = `Rollback to version ${targetVersion}`

    // 2. Restore published_data and puck_data from the target version
    const { data: updatedPage, error: updateErr } = await adminClient
      .from('landing_pages')
      .update({
        puck_data: targetRecord.puck_data,
        published_data: targetRecord.puck_data,
        is_published: true,
        published_version: newPublishedVersion,
        draft_version: newDraftVersion,
        published_at: now,
        published_by: userId,
        updated_at: now,
      })
      .eq('page_id', pageId)
      .eq('tenant_id', tenantId)
      .select()
      .single()

    if (updateErr) throw updateErr

    // 3. Record the new version snapshot resulting from the rollback
    await adminClient
      .from('institutional_page_versions')
      .insert({
        page_id: pageId,
        tenant_id: tenantId,
        version: newPublishedVersion,
        puck_data: targetRecord.puck_data,
        change_summary: rollbackSummary,
        published_by: userId,
        created_at: now,
      })

    // 4. Emit tamper-evident enterprise audit log
    safeAnalytics(async () => {
      await recordEnterpriseAuditEvent({
        tenantId,
        category: 'admin',
        action: 'landing_page.rolled_back',
        actorId: userId,
        actorType: 'admin',
        resourceType: 'landing_page',
        resourceId: pageId,
        outcome: 'success',
        details: {
          target_version: targetVersion,
          new_version: newPublishedVersion,
          slug: existingPage.slug,
        },
      })
    }, 'landing_page_rollback_audit')

    revalidatePath('/[locale]/dashboard/admin/landing-page', 'page')
    revalidatePath('/[locale]', 'page')
    if (existingPage.slug !== 'home') {
      revalidatePath(`/[locale]/p/${existingPage.slug}`, 'page')
    }

    return { success: true, data: mapRow(updatedPage) }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) } as ActionResult<LandingPage>
  }
}

export async function getPageVersions(
  pageId: string
): Promise<ActionResult<InstitutionalPageVersion[]>> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    const { data, error } = await adminClient
      .from('institutional_page_versions')
      .select('*')
      .eq('page_id', pageId)
      .eq('tenant_id', tenantId)
      .order('version', { ascending: false })

    if (error) throw error

    const versions: InstitutionalPageVersion[] = (data ?? []).map((row) => ({
      id: row.id,
      page_id: row.page_id,
      tenant_id: row.tenant_id,
      version: row.version,
      puck_data: row.puck_data as Data,
      change_summary: row.change_summary,
      published_by: row.published_by,
      created_at: row.created_at,
    }))

    return { success: true, data: versions }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) } as ActionResult<InstitutionalPageVersion[]>
  }
}

export async function deleteLandingPage(id: string): Promise<ActionResult> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    const { data: existing } = await adminClient
      .from('landing_pages')
      .select('tenant_id, is_published, slug')
      .eq('page_id', id)
      .single()
    if (!existing || existing.tenant_id !== tenantId) throw new Error('Access denied')
    if (existing.is_published) throw new Error('Cannot delete a published page. Unpublish it first.')

    const { error } = await adminClient
      .from('landing_pages')
      .delete()
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
    if (error) throw error

    const userId = await getCurrentUserId().catch(() => null)
    safeAnalytics(async () => {
      await recordEnterpriseAuditEvent({
        tenantId,
        category: 'admin',
        action: 'landing_page.deleted',
        actorId: userId,
        actorType: 'admin',
        resourceType: 'landing_page',
        resourceId: id,
        outcome: 'success',
        details: { slug: existing.slug },
      })
    }, 'landing_page_deleted_audit')

    revalidatePath('/[locale]/dashboard/admin/landing-page', 'page')
    return { success: true }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) }
  }
}

export async function duplicateLandingPage(id: string, newName: string): Promise<ActionResult<LandingPage>> {
  try {
    await verifyAdminAccess()
    const tenantId = await getCurrentTenantId()
    const adminClient = createAdminClient()

    const nameError = validateName(newName)
    if (nameError) return { success: false, error: nameError } as ActionResult<LandingPage>

    const limitError = await checkFreePlanPageLimit(adminClient, tenantId)
    if (limitError) return { success: false, error: limitError } as ActionResult<LandingPage>

    const { data: original } = await adminClient
      .from('landing_pages')
      .select('*')
      .eq('page_id', id)
      .eq('tenant_id', tenantId)
      .single()
    if (!original) throw new Error('Landing page not found')

    const baseSlug = original.slug
    const suffix = `-copy-${Date.now().toString(36)}`
    const dupSlug = `${baseSlug}${suffix}`.slice(0, MAX_SLUG_LENGTH)

    const { data, error } = await adminClient
      .from('landing_pages')
      .insert({
        tenant_id: tenantId,
        title: newName.trim().slice(0, MAX_NAME_LENGTH),
        slug: dupSlug,
        page_type: original.page_type || 'custom',
        puck_data: original.puck_data,
        published_data: null,
        draft_version: 1,
        published_version: null,
        schema_version: 1,
        is_published: false,
      })
      .select()
      .single()
    if (error) throw error
    revalidatePath('/[locale]/dashboard/admin/landing-page', 'page')
    return { success: true, data: mapRow(data) }
  } catch (err) {
    return { success: false, error: friendlyDbError(err) } as ActionResult<LandingPage>
  }
}
