'use client'

import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'

const REF_CODE_RE = /^[A-Za-z0-9_-]{3,40}$/

/**
 * Captures `?ref=CODE` referral links on any public landing/catalog page into
 * a 30-day first-party cookie so checkout can credit the referrer.
 */
export function ReferralTracker() {
  const searchParams = useSearchParams()

  useEffect(() => {
    const raw = searchParams.get('ref')?.trim()
    if (!raw || !REF_CODE_RE.test(raw)) return
    const normalized = raw.toUpperCase()
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `hottn_ref=${encodeURIComponent(normalized)}; Path=/; Max-Age=2592000; SameSite=Lax${secure}`
  }, [searchParams])

  return null
}
