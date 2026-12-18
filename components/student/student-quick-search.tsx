'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next-nprogress-bar'
import { useLocale } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { IconBook, IconFileText, IconLoader2, IconSearch } from '@tabler/icons-react'

interface QuickSearchItem {
  type: 'course' | 'lesson'
  title: string
  subtitle: string
  href: string
}

export function StudentQuickSearch() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<QuickSearchItem[]>([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const router = useRouter()
  const locale = useLocale()

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (!open) return
    let active = true
    const timer = setTimeout(async () => {
      setLoading(true)
      setSearchError(false)
      try {
        const res = await fetch(`/api/student/quick-search?q=${encodeURIComponent(query)}`)
        if (res.ok && active) {
          const json = await res.json()
          setItems(json.items || [])
        } else if (active) {
          setSearchError(true)
        }
      } catch {
        if (active) setSearchError(true)
      } finally {
        if (active) setLoading(false)
      }
    }, 180)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [open, query])

  const handleSelect = (href: string) => {
    setOpen(false)
    const localized = href.startsWith(`/${locale}/`) ? href : `/${locale}${href}`
    router.push(localized)
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="student-quick-search-trigger"
        className="hidden sm:inline-flex h-8 gap-2 text-xs text-muted-foreground"
      >
        <IconSearch className="h-3.5 w-3.5" />
        <span>Quick jump</span>
        <kbd className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">⌘K</kbd>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg p-0 gap-0 overflow-hidden" data-testid="student-quick-search-dialog">
          <DialogHeader className="sr-only">
            <DialogTitle>Quick search courses and lessons</DialogTitle>
          </DialogHeader>
          <div className="flex items-center border-b px-3">
            <IconSearch className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your courses and lessons..."
              data-testid="student-quick-search-input"
              className="border-0 shadow-none focus-visible:ring-0"
              autoFocus
            />
            {loading && <IconLoader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
          </div>
          <div className="max-h-80 overflow-y-auto p-2">
            {searchError ? (
              <p className="py-8 text-center text-sm text-destructive">
                Search failed. Please try again.
              </p>
            ) : items.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {loading ? 'Searching...' : 'No matching courses or lessons found.'}
              </p>
            ) : (
              <div className="space-y-1">
                {items.map((item) => (
                  <button
                    key={`${item.type}-${item.href}`}
                    type="button"
                    onClick={() => handleSelect(item.href)}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
                  >
                    {item.type === 'course' ? (
                      <IconBook className="h-4 w-4 shrink-0 text-primary" />
                    ) : (
                      <IconFileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
