'use client'

type MarketingEventName = 'Lead' | 'InitiateCheckout' | 'Purchase'

interface MarketingEventPayload {
  value?: number
  currency?: string
  content_name?: string
}

/**
 * Emits standard Meta Pixel and Google Analytics 4 conversion events when those
 * trackers are configured on the tenant storefront. Safe no-op otherwise.
 */
export function trackMarketingEvent(
  eventName: MarketingEventName,
  payload?: MarketingEventPayload,
): void {
  if (typeof window === 'undefined') return
  const win = window as unknown as {
    fbq?: (...args: unknown[]) => void
    gtag?: (...args: unknown[]) => void
  }

  const cleanParams: Record<string, string | number> = {}
  if (typeof payload?.value === 'number' && Number.isFinite(payload.value)) {
    cleanParams.value = payload.value
  }
  if (payload?.currency) {
    cleanParams.currency = payload.currency.toUpperCase()
  }
  if (payload?.content_name) {
    cleanParams.content_name = payload.content_name
  }

  try {
    if (typeof win.fbq === 'function') {
      win.fbq('track', eventName, cleanParams)
    }
    if (typeof win.gtag === 'function') {
      const gaEvent =
        eventName === 'Lead'
          ? 'generate_lead'
          : eventName === 'InitiateCheckout'
            ? 'begin_checkout'
            : 'purchase'
      win.gtag('event', gaEvent, cleanParams)
    }
  } catch {
    /* analytics must never interrupt buyer flows */
  }
}
