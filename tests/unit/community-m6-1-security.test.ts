import { describe, expect, it, vi } from 'vitest'
import {
  checkCommunityWriteLimit,
  computeCommunityContentHash,
  resolveOrCreateCommunitySpace,
  validateCommunityText,
} from '@/lib/community/security'
import { visiblePostsQuery } from '@/lib/community/feed'

describe('M6.1 community security helpers', () => {
  it('computes deterministic normalized content hashes', () => {
    const a = computeCommunityContentHash('  Hello   World!  ')
    const b = computeCommunityContentHash('hello world!')
    const c = computeCommunityContentHash('different post')
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    expect(a).toHaveLength(64)
  })

  it('rejects empty, oversized, XSS, and minor-safe external links', () => {
    expect(validateCommunityText('   ', { maxLength: 500 })).toEqual({
      ok: false,
      error: 'Content is required',
    })
    expect(validateCommunityText('x'.repeat(501), { maxLength: 500 })).toEqual({
      ok: false,
      error: 'Content must be under 500 characters',
    })
    expect(
      validateCommunityText('Check <script>alert(1)</script>', { maxLength: 500 })
    ).toEqual({
      ok: false,
      error: 'Unsafe script or URI content is not permitted',
    })
    expect(
      validateCommunityText('Click javascript:alert(1)', { maxLength: 500 })
    ).toEqual({
      ok: false,
      error: 'Unsafe script or URI content is not permitted',
    })
    expect(
      validateCommunityText('Visit https://example.com', {
        maxLength: 500,
        minorSafeMode: true,
      })
    ).toEqual({
      ok: false,
      error: 'External links are disabled in minor-safe community spaces',
    })
    const okMinor = validateCommunityText('Normal study question\u0000', {
      maxLength: 500,
      minorSafeMode: true,
    })
    expect(okMinor).toMatchObject({
      ok: true,
      sanitized: 'Normal study question',
    })
  })

  it('enforces atomic write limit RPC and handles missing rpc mock safely', async () => {
    const fallbackClient = {} as never
    expect(
      await checkCommunityWriteLimit(fallbackClient, {
        tenantId: 't1',
        userId: 'u1',
        kind: 'post',
        contentHash: 'abc',
      })
    ).toEqual({ allowed: true })

    const rpcAllowed = {
      rpc: vi.fn().mockResolvedValue({ data: { allowed: true }, error: null }),
    } as never
    expect(
      await checkCommunityWriteLimit(rpcAllowed, {
        tenantId: 't1',
        userId: 'u1',
        kind: 'post',
        contentHash: 'abc',
      })
    ).toEqual({ allowed: true })

    const rpcDuplicate = {
      rpc: vi.fn().mockResolvedValue({
        data: { allowed: false, reason: 'duplicate' },
        error: null,
      }),
    } as never
    expect(
      await checkCommunityWriteLimit(rpcDuplicate, {
        tenantId: 't1',
        userId: 'u1',
        kind: 'comment',
        contentHash: 'abc',
        targetId: 'p1',
      })
    ).toEqual({ allowed: false, reason: 'duplicate' })
  })

  it('requires courseId or cohortId for scoped space resolution', async () => {
    const dummyClient = {} as never
    expect(
      await resolveOrCreateCommunitySpace(dummyClient, {
        tenantId: 't1',
        spaceType: 'course',
      })
    ).toBeNull()
    expect(
      await resolveOrCreateCommunitySpace(dummyClient, {
        tenantId: 't1',
        spaceType: 'cohort',
      })
    ).toBeNull()
  })

  it('scopes visiblePostsQuery to school, course, or cohort and rejects missing ids', () => {
    const calls: Array<[string, ...unknown[]]> = []
    const makeChain = () => {
      const chain = {
        select: (...a: unknown[]) => {
          calls.push(['select', ...a])
          return chain
        },
        eq: (...a: unknown[]) => {
          calls.push(['eq', ...a])
          return chain
        },
        is: (...a: unknown[]) => {
          calls.push(['is', ...a])
          return chain
        },
        not: (...a: unknown[]) => {
          calls.push(['not', ...a])
          return chain
        },
      }
      return chain
    }
    const admin = { from: () => makeChain() } as never

    expect(() =>
      visiblePostsQuery(admin, {
        columns: 'id',
        tenantId: 't1',
        scope: 'course',
        blockedIds: [],
      })
    ).toThrow('A course feed needs a course id')

    expect(() =>
      visiblePostsQuery(admin, {
        columns: 'id',
        tenantId: 't1',
        scope: 'cohort',
        blockedIds: [],
      })
    ).toThrow('A cohort feed needs a cohort id')

    calls.length = 0
    visiblePostsQuery(admin, {
      columns: 'id',
      tenantId: 't1',
      scope: 'cohort',
      cohortId: 'cohort-1',
      blockedIds: ['blocked-1'],
    })
    expect(calls).toContainEqual(['eq', 'cohort_id', 'cohort-1'])
    expect(calls).toContainEqual(['is', 'course_id', null])
    expect(calls).toContainEqual(['not', 'author_id', 'in', '(blocked-1)'])
  })
})
