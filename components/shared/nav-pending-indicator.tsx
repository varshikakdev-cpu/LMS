'use client'

import { useLinkStatus } from 'next/link'
import { IconLoader2 } from '@tabler/icons-react'

/**
 * Renders a subtle inline spinner inside a <Link> while Next.js is
 * transitioning to an un-prefetched dynamic RSC route.
 */
export function NavPendingIndicator({ className = '' }: { className?: string }) {
  const { pending } = useLinkStatus()
  if (!pending) return null
  return <IconLoader2 className={`ml-auto h-3.5 w-3.5 shrink-0 animate-spin opacity-70 ${className}`} aria-hidden="true" />
}
