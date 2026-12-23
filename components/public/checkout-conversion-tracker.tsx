'use client'

import { useEffect, useRef } from 'react'
import { trackMarketingEvent } from '@/lib/marketing/pixel-events'

export function CheckoutConversionTracker({
  value,
  currency,
  contentName,
}: {
  value: number
  currency: string
  contentName: string
}) {
  const sent = useRef(false)

  useEffect(() => {
    if (sent.current) return
    sent.current = true
    trackMarketingEvent('Purchase', { value, currency, content_name: contentName })
  }, [value, currency, contentName])

  return null
}
