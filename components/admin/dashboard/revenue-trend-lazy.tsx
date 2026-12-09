'use client'

import dynamic from 'next/dynamic'

export const RevenueTrend = dynamic(
  () => import('./revenue-trend').then((m) => ({ default: m.RevenueTrend })),
  {
    ssr: false,
    loading: () => <div className="h-44 w-full animate-pulse rounded bg-muted/40" />,
  },
)
