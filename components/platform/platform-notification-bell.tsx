'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { IconBell, IconCheck, IconInbox, IconLifebuoy, IconReceipt } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

export interface PlatformBellItem {
  id: string
  kind: 'ticket' | 'billing'
  title: string
  subtitle: string
  href: string
  status: string
  priority?: string
  createdAt: string
}

const POLL_MS = 30_000

export function PlatformNotificationBell({
  items: initialItems,
  userId,
}: {
  items: PlatformBellItem[]
  userId: string
}) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<PlatformBellItem[]>(initialItems)
  const [filter, setFilter] = useState<'all' | 'ticket' | 'billing'>('all')
  const [ackMap, setAckMap] = useState<Record<string, string>>({})
  const seenIdsRef = useRef<Set<string>>(new Set(initialItems.map((i) => i.id)))
  const storageKey = `platform_bell_ack_${userId}`

  useEffect(() => {
    setItems(initialItems)
    for (const item of initialItems) seenIdsRef.current.add(item.id)
  }, [initialItems])

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) setAckMap(JSON.parse(raw) as Record<string, string>)
    } catch {
      // ignore localStorage errors
    }
  }, [storageKey])

  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/platform/notifications', { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as { items?: PlatformBellItem[] }
        if (!Array.isArray(data.items)) return

        for (const item of data.items) {
          if (!seenIdsRef.current.has(item.id)) {
            seenIdsRef.current.add(item.id)
            const urgentTag = item.priority === 'urgent' || item.priority === 'high' ? `[${item.priority.toUpperCase()}] ` : ''
            toast.info(`${urgentTag}${item.title}`, {
              description: item.subtitle,
            })
          }
        }
        setItems(data.items)
      } catch {
        // ignore transient poll failures
      }
    }, POLL_MS)

    return () => clearInterval(interval)
  }, [])

  const isUnread = (item: PlatformBellItem) => {
    const ackedAt = ackMap[item.id]
    if (!ackedAt) return true
    return new Date(item.createdAt).getTime() > new Date(ackedAt).getTime()
  }

  const persistAck = (next: Record<string, string>) => {
    setAckMap(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // ignore localStorage errors
    }
  }

  const acknowledgeOne = (item: PlatformBellItem) => {
    persistAck({ ...ackMap, [item.id]: item.createdAt })
  }

  const acknowledgeAll = () => {
    const next = { ...ackMap }
    for (const item of items) {
      next[item.id] = item.createdAt
    }
    persistAck(next)
  }

  const unreadCount = useMemo(() => items.filter(isUnread).length, [items, ackMap])
  const filteredItems = useMemo(
    () => (filter === 'all' ? items : items.filter((i) => i.kind === filter)),
    [items, filter],
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
          />
        }
      >
        <IconBell className="h-5 w-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 sm:w-96 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold">Platform Notifications</p>
            {unreadCount > 0 && (
              <Badge variant="secondary" className="text-[10px]">
                {unreadCount} new
              </Badge>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={acknowledgeAll}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <IconCheck className="h-3.5 w-3.5" />
              Mark all seen
            </button>
          )}
        </div>

        <div className="flex gap-1.5 border-b px-3 py-2">
          {(['all', 'ticket', 'billing'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filter === tab
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {tab === 'all' ? `All (${items.length})` : tab === 'ticket' ? 'Tickets' : 'Billing'}
            </button>
          ))}
        </div>

        {filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
            <IconInbox className="h-6 w-6 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">No pending requests in this filter</p>
          </div>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {filteredItems.map((item) => {
              const unread = isUnread(item)
              const isUrgent = item.priority === 'urgent' || item.priority === 'high'
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    onClick={() => {
                      acknowledgeOne(item)
                      setOpen(false)
                    }}
                    className={`flex items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/50 ${
                      unread ? 'bg-primary/5' : ''
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                        isUrgent
                          ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                          : 'bg-primary/10 text-primary'
                      }`}
                    >
                      {item.kind === 'ticket' ? (
                        <IconLifebuoy className="h-4 w-4" />
                      ) : (
                        <IconReceipt className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />}
                        <p className="truncate font-medium">{item.title}</p>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">{item.subtitle}</p>
                      <div className="mt-1 flex items-center gap-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                        <span>{item.status.replace('_', ' ')}</span>
                        {isUrgent && (
                          <span className="rounded bg-red-500/15 px-1 py-0.2 font-semibold text-red-600 dark:text-red-400">
                            {item.priority}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}

        <div className="border-t px-4 py-2.5 text-center">
          <Link
            href="/platform/support"
            onClick={() => setOpen(false)}
            className="text-xs font-medium text-primary hover:underline"
          >
            View all support requests
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  )
}
