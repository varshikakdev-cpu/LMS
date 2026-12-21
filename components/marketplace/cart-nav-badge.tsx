'use client'

import Link from 'next/link'
import { ShoppingCart } from 'lucide-react'
import { useLocale } from 'next-intl'
import { useEffect, useState } from 'react'

export function CartNavBadge({ initialCount = 0, href }: { initialCount?: number; href?: string }) {
  const locale = useLocale()
  const cartHref = href ?? `/${locale}/cart`
  const [count, setCount] = useState(initialCount)

  useEffect(() => {
    // Fetch live cart count on mount
    fetch('/api/marketplace/cart')
      .then((res) => {
        if (res.ok) return res.json()
        return null
      })
      .then((data) => {
        if (data && typeof data.item_count === 'number') {
          setCount(data.item_count)
        }
      })
      .catch(() => {
        // Silent failure if unauthenticated
      })
  }, [])

  return (
    <Link
      href={cartHref}
      className="relative p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors inline-flex items-center justify-center"
      aria-label="View Shopping Cart"
    >
      <ShoppingCart className="w-5 h-5" />
      {count > 0 && (
        <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground animate-in zoom-in-75">
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Link>
  )
}
