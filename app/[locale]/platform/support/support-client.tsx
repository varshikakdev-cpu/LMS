'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { toast } from 'sonner'
import { IconCheck, IconExternalLink, IconLifebuoy, IconSearch, IconSend } from '@tabler/icons-react'
import {
  replyAndUpdatePlatformTicket,
  type PlatformSupportTicket,
  type SupportTicketCategory,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from '@/app/actions/platform-tickets'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

const CATEGORY_LABELS: Record<SupportTicketCategory, string> = {
  plan_upgrade: 'Plan / Quota Upgrade',
  comped_request: 'Comped / Offer Request',
  custom_domain: 'Custom Domain Setup',
  billing: 'Billing & Invoices',
  technical: 'Technical Issue',
  feature_request: 'Feature Request',
  support: 'General Support',
}

const PRIORITY_STYLES: Record<SupportTicketPriority, string> = {
  low: 'bg-muted text-muted-foreground',
  normal: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
  high: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  urgent: 'bg-red-500/15 text-red-600 dark:text-red-400',
}

const PRIORITY_RANK: Record<SupportTicketPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
}

const PRIORITY_LABELS: Record<SupportTicketPriority, string> = {
  urgent: 'Urgent',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
}

const STATUS_LABELS: Record<SupportTicketStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
}

const STATUS_STYLES: Record<SupportTicketStatus, string> = {
  open: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  in_progress: 'bg-blue-500/15 text-blue-700 dark:text-blue-400',
  resolved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  closed: 'bg-muted text-muted-foreground',
}

const QUICK_REPLIES = [
  {
    label: 'Investigating',
    text: 'Thank you for reaching out. We are reviewing your request and will update you shortly.',
  },
  {
    label: 'Offer Applied',
    text: 'Good news — we have applied a special offer / plan adjustment to your organization. Please refresh your Billing page to view it.',
  },
  {
    label: 'Resolved',
    text: 'This request has been resolved. Feel free to reply here if you need any further assistance!',
  },
] as const

export function PlatformSupportClient({
  initialTickets,
  activeFilter,
}: {
  initialTickets: PlatformSupportTicket[]
  activeFilter: string
}) {
  const router = useRouter()
  const locale = useLocale()
  const [isPending, startTransition] = useTransition()
  const [selectedId, setSelectedId] = useState<string | null>(initialTickets[0]?.ticket_id ?? null)
  const [replyText, setReplyText] = useState('')
  const [nextStatus, setNextStatus] = useState<SupportTicketStatus | undefined>(undefined)

  // High-volume search & filters
  const [search, setSearch] = useState('')
  const [priorityFilter, setPriorityFilter] = useState<string>('all')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase()
    return initialTickets
      .filter((t) => {
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false
        if (categoryFilter !== 'all' && t.category !== categoryFilter) return false
        if (!q) return true
        return (
          t.subject.toLowerCase().includes(q) ||
          (t.tenant_name || '').toLowerCase().includes(q) ||
          (t.tenant_slug || '').toLowerCase().includes(q) ||
          (t.creator_name || '').toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        const aActive = a.status === 'open' || a.status === 'in_progress'
        const bActive = b.status === 'open' || b.status === 'in_progress'
        if (aActive !== bActive) return aActive ? -1 : 1
        const rankDiff = (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2)
        if (rankDiff !== 0) return rankDiff
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
      })
  }, [initialTickets, search, priorityFilter, categoryFilter])

  const selected =
    filteredTickets.find((t) => t.ticket_id === selectedId) ?? filteredTickets[0] ?? null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected) return
    const statusToSave = nextStatus ?? selected.status
    if (!replyText.trim() && statusToSave === selected.status) {
      toast.info('Write a reply or choose a new status')
      return
    }
    startTransition(async () => {
      const res = await replyAndUpdatePlatformTicket({
        ticketId: selected.ticket_id,
        status: statusToSave,
        reply: replyText,
      })
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success('Ticket updated')
      setReplyText('')
      setNextStatus(undefined)
      router.refresh()
    })
  }

  const handleQuickResolve = () => {
    if (!selected) return
    startTransition(async () => {
      const res = await replyAndUpdatePlatformTicket({
        ticketId: selected.ticket_id,
        status: 'resolved',
        reply: replyText.trim() || undefined,
      })
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success('Ticket marked as resolved')
      setReplyText('')
      setNextStatus(undefined)
      router.refresh()
    })
  }

  return (
    <div className="space-y-5">
      {/* Status Tabs + Search & Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {(['all', 'open', 'in_progress', 'resolved', 'closed'] as const).map((tab) => (
            <Button
              key={tab}
              variant={activeFilter === tab ? 'default' : 'outline'}
              size="sm"
              nativeButton={false}
              render={<Link href={tab === 'all' ? `/${locale}/platform/support` : `/${locale}/platform/support?status=${tab}`} />}
            >
              {tab === 'all' ? 'All' : STATUS_LABELS[tab]}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <IconSearch className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search org, subject, requester..."
              className="h-9 pl-8 text-sm"
            />
          </div>
          <Select value={priorityFilter} onValueChange={(v) => v && setPriorityFilter(v)}>
            <SelectTrigger className="h-9 w-[140px]" aria-label="Filter by priority">
              <SelectValue placeholder="All Priorities">
                {priorityFilter === 'all'
                  ? 'All Priorities'
                  : (PRIORITY_LABELS[priorityFilter as SupportTicketPriority] ?? priorityFilter)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priorities</SelectItem>
              <SelectItem value="urgent">Urgent</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={(v) => v && setCategoryFilter(v)}>
            <SelectTrigger className="h-9 w-[170px]" aria-label="Filter by category">
              <SelectValue placeholder="All Categories">
                {categoryFilter === 'all'
                  ? 'All Categories'
                  : (CATEGORY_LABELS[categoryFilter as SupportTicketCategory] ?? categoryFilter)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {filteredTickets.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-14 text-center">
            <IconLifebuoy className="h-8 w-8 text-muted-foreground" />
            <p className="font-medium">No matching tickets</p>
            <p className="text-sm text-muted-foreground">
              {initialTickets.length === 0
                ? 'Requests submitted by Organization Admins appear here.'
                : 'Try clearing your search or priority/category filters.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              Showing {filteredTickets.length} of {initialTickets.length} request{initialTickets.length === 1 ? '' : 's'} (sorted by priority)
            </p>
            <div className="max-h-[680px] space-y-2.5 overflow-y-auto pr-1">
              {filteredTickets.map((ticket) => {
                const active = selected?.ticket_id === ticket.ticket_id
                return (
                  <button
                    key={ticket.ticket_id}
                    type="button"
                    onClick={() => {
                      setSelectedId(ticket.ticket_id)
                      setNextStatus(undefined)
                    }}
                    className={`w-full rounded-xl border p-4 text-left transition-colors ${
                      active ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="line-clamp-1 font-semibold text-sm">{ticket.subject}</p>
                      <Badge variant="secondary" className={`shrink-0 text-[10px] ${STATUS_STYLES[ticket.status]}`}>
                        {STATUS_LABELS[ticket.status]}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs font-medium text-muted-foreground">
                      {ticket.tenant_name || 'Organization'} ({ticket.tenant_slug || '—'})
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{CATEGORY_LABELS[ticket.category]}</span>
                      <span>•</span>
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${PRIORITY_STYLES[ticket.priority]}`}>
                        {PRIORITY_LABELS[ticket.priority]}
                      </span>
                      <span className="ml-auto" suppressHydrationWarning>{new Date(ticket.updated_at).toLocaleDateString()}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {selected && (
            <Card className="flex flex-col">
              <CardHeader className="border-b">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">{selected.subject}</CardTitle>
                    <CardDescription className="mt-1">
                      {selected.tenant_name} ({selected.tenant_slug}) · Plan:{' '}
                      <span className="capitalize">{selected.tenant_plan || 'free'}</span> · Requested by{' '}
                      {selected.creator_name || 'Admin'}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    {selected.status !== 'resolved' && selected.status !== 'closed' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={handleQuickResolve}
                        className="gap-1.5 text-emerald-600 dark:text-emerald-400"
                      >
                        <IconCheck className="h-3.5 w-3.5" />
                        Mark Resolved
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      nativeButton={false}
                      render={<Link href={`/${locale}/platform/tenants/${selected.tenant_id}`} />}
                      className="gap-1.5"
                    >
                      Manage Org
                      <IconExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="flex flex-1 flex-col gap-4 pt-5">
                <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                  {selected.messages.map((msg) => {
                    const isSuper = msg.sender_role === 'super_admin'
                    return (
                      <div
                        key={msg.message_id}
                        className={`rounded-xl border p-3.5 text-sm ${
                          isSuper ? 'border-primary/30 bg-primary/5' : 'bg-muted/30'
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {isSuper ? 'Super Admin Team' : msg.sender_name || selected.tenant_name || 'Org Admin'}
                          </span>
                          <span suppressHydrationWarning>{new Date(msg.created_at).toLocaleString()}</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                      </div>
                    )
                  })}
                </div>

                <form onSubmit={handleSubmit} className="mt-auto space-y-3 border-t pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Label htmlFor="platform-reply">Reply & Status</Label>
                    <Select
                      value={nextStatus ?? selected.status}
                      onValueChange={(v) => setNextStatus(v as SupportTicketStatus)}
                    >
                      <SelectTrigger className="w-[160px]" aria-label="Ticket status">
                        <SelectValue>
                          {STATUS_LABELS[nextStatus ?? selected.status]}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="open">Open</SelectItem>
                        <SelectItem value="in_progress">In Progress</SelectItem>
                        <SelectItem value="resolved">Resolved</SelectItem>
                        <SelectItem value="closed">Closed</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Quick Canned Replies */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">Quick replies:</span>
                    {QUICK_REPLIES.map((qr) => (
                      <button
                        key={qr.label}
                        type="button"
                        onClick={() => setReplyText(qr.text)}
                        className="rounded-md border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        + {qr.label}
                      </button>
                    ))}
                  </div>

                  <Textarea
                    id="platform-reply"
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write an official response to the organization admin..."
                    disabled={isPending}
                  />
                  <div className="flex justify-end">
                    <Button type="submit" disabled={isPending} className="gap-2">
                      <IconSend className="h-4 w-4" />
                      {isPending ? 'Saving...' : 'Send Reply & Update'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
