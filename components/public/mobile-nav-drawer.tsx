'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { IconMenu2, IconX } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'

export interface MobileNavItem {
  label: string
  href: string
}

export function MobileNavDrawer({
  links,
  loginHref,
  loginLabel,
  ctaHref,
  ctaLabel,
  dashboardHref,
  dashboardLabel,
  isLoggedIn,
}: {
  links: MobileNavItem[]
  loginHref?: string
  loginLabel?: string
  ctaHref?: string
  ctaLabel?: string
  dashboardHref?: string
  dashboardLabel?: string
  isLoggedIn: boolean
}) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  return (
    <div className="lg:hidden">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={open}
        aria-controls="public-mobile-nav-drawer"
        data-testid="public-mobile-nav-toggle"
        onClick={() => setOpen((prev) => !prev)}
        className="h-9 w-9"
      >
        {open ? <IconX className="h-5 w-5" /> : <IconMenu2 className="h-5 w-5" />}
      </Button>

      {open && (
        <div
          id="public-mobile-nav-drawer"
          role="dialog"
          aria-label="Mobile navigation"
          data-testid="public-mobile-nav-drawer"
          className="fixed inset-x-0 top-16 z-50 border-b border-border bg-background/95 p-4 shadow-lg backdrop-blur-md"
        >
          <nav className="flex flex-col space-y-2" aria-label="Mobile links">
            {links.map((item) => (
              <Link
                key={item.href + item.label}
                href={item.href}
                onClick={() => setOpen(false)}
                className="rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                {item.label}
              </Link>
            ))}

            <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
              {isLoggedIn && dashboardHref && dashboardLabel ? (
                <Link href={dashboardHref} onClick={() => setOpen(false)}>
                  <Button variant="outline" className="w-full">
                    {dashboardLabel}
                  </Button>
                </Link>
              ) : (
                <>
                  {loginHref && loginLabel && (
                    <Link href={loginHref} onClick={() => setOpen(false)}>
                      <Button variant="outline" className="w-full">
                        {loginLabel}
                      </Button>
                    </Link>
                  )}
                  {ctaHref && ctaLabel && (
                    <Link href={ctaHref} onClick={() => setOpen(false)}>
                      <Button className="w-full font-medium">
                        {ctaLabel}
                      </Button>
                    </Link>
                  )}
                </>
              )}
            </div>
          </nav>
        </div>
      )}
    </div>
  )
}
