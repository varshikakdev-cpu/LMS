import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import ta from '@/messages/ta.json'
import manifest from '@/app/manifest'

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const out: string[] = []
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out.push(...flattenKeys(v as Record<string, unknown>, key))
    } else {
      out.push(key)
    }
  }
  return out.sort()
}

describe('M7 Full Tamil Localization & PWA Security', () => {
  it('maintains 100% key parity across en, es, and ta message catalogs', () => {
    const enKeys = flattenKeys(en as unknown as Record<string, unknown>)
    const esKeys = flattenKeys(es as unknown as Record<string, unknown>)
    const taKeys = flattenKeys(ta as unknown as Record<string, unknown>)
    expect(esKeys).toEqual(enKeys)
    expect(taKeys).toEqual(enKeys)
  })

  it('has Tamil Unicode translations across core user-facing namespaces', () => {
    const tamilRe = /[\u0B80-\u0BFF]/
    expect(ta.navbar.courses).toMatch(tamilRe)
    expect(ta.sidebar.dashboard).toMatch(tamilRe)
    expect(ta.userNav.logout).toMatch(tamilRe)
    expect(ta.welcomeHero.continueLearning).toMatch(tamilRe)
    expect(ta.statsCards.lessonsCompleted).toMatch(tamilRe)
    expect(ta.upcomingExams.title).toMatch(tamilRe)
    expect(ta.recentActivity.title).toMatch(tamilRe)
    expect(ta.certificates.viewCertificate).toMatch(tamilRe)
    expect(ta.errors.notFound.title).toMatch(tamilRe)
    expect(ta.offline.title).toMatch(tamilRe)
    expect(ta.aristotle.name).toMatch(tamilRe)
    expect(ta.aiGovernance.title).toMatch(tamilRe)
    expect(ta.coursesCatalog.title).toMatch(tamilRe)
    expect(ta.courseSearch.placeholder).toMatch(tamilRe)
  })

  it('produces a valid standalone PWA web app manifest', () => {
    const m = manifest()
    expect(m.name).toBe('MAKT Learning')
    expect(m.short_name).toBe('MAKT')
    expect(m.display).toBe('standalone')
    expect(m.start_url).toBe('/en')
    expect(Array.isArray(m.icons) && m.icons.length).toBeGreaterThanOrEqual(2)
  })

  it('enforces PWA service worker security boundaries against private/API/auth caching', () => {
    const sw = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8')
    expect(sw).toContain("'/api/'")
    expect(sw).toContain("'/auth/'")
    expect(sw).toContain("'/dashboard/'")
    expect(sw).toContain("req.headers.has('authorization')")
    expect(sw).toContain("type === 'LOGOUT'")
    expect(sw).toContain("caches.delete")
    expect(sw).toContain('/ta/offline')
    expect(sw).toContain('/en/offline')
    expect(sw).toContain("(await cache.match('/en/offline')) || Response.error()")
  })
})
