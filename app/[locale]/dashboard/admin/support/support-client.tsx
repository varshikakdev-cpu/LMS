'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { IconLifebuoy, IconMessageCircle, IconPlus, IconSend } from '@tabler/icons-react'
import {
  createTenantSupportTicket,
  replyToTenantSupportTicket,
  type PlatformSupportTicket,
  type SupportTicketCategory,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from '@/app/actions/platform-tickets'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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

const STATUS_STYLES: Record<SupportTicketStatus, string> = {
  open: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  in_progress: 'bg-blue-500/15 text-blue-700 dark:text-blue-400',
  resolved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  closed: 'bg-muted text-muted-foreground',
}

export function SupportTicketsClient({ initialTickets }: { initialTickets: PlatformSupportTicket[] }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [createOpen, setCreateOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(initialTickets[0]?.ticket_id ?? null)

  const [category, setCategory] = useState<SupportTicketCategory>('plan_upgrade')
  const [priority, setPriority] = useState<SupportTicketPriority>('normal')
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [replyText, setReplyText] = useState('')

  const selected = initialTickets.find((t) => t.ticket_id === selectedId) ?? initialTickets[0] ?? null

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    if (!subject.trim() || !description.trim()) {
      toast.error('Please enter both a subject and details')
      return
    }
    startTransition(async () => {
      const res = await createTenantSupportTicket({
        category,
        priority,
        subject,
        description,
      })
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success('Request sent to Super Admin team')
      setSubject('')
      setDescription('')
      setCreateOpen(false)
      setSelectedId(res.ticketId)
      router.refresh()
    })
  }

  const handleReply = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected || !replyText.trim()) return
    startTransition(async () => {
      const res = await replyToTenantSupportTicket({
        ticketId: selected.ticket_id,
        message: replyText,
      })
      if (!res.success) {
        toast.error(res.error)
        return
      }
      toast.success('Reply sent')
      setReplyText('')
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          {initialTickets.length === 0
            ? 'Need an upgrade, custom domain verification, or help from the platform team?'
            : `${initialTickets.length} request${initialTickets.length === 1 ? '' : 's'} submitted`}
        </div>
        <Button onClick={() => setCreateOpen(true)} className="gap-2">
          <IconPlus className="h-4 w-4" />
          New Request to Super Admin
        </Button>
      </div>

      {initialTickets.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <IconLifebuoy className="h-6 w-6 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold">No requests yet</h3>
              <p className="max-w-md text-sm text-muted-foreground">
                Send a ticket directly to the Super Admin team for plan upgrades, comped offers, custom domain help, or bug reports.
              </p>
            </div>
            <Button onClick={() => setCreateOpen(true)} className="mt-2 gap-2">
              <IconPlus className="h-4 w-4" />
              Create First Request
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
          <div className="space-y-2.5">
            {initialTickets.map((ticket) => {
              const active = selected?.ticket_id === ticket.ticket_id
              return (
                <button
                  key={ticket.ticket_id}
                  type="button"
                  onClick={() => setSelectedId(ticket.ticket_id)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    active ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-1 font-medium text-sm">{ticket.subject}</p>
                    <Badge variant="secondary" className={`shrink-0 text-[10px] ${STATUS_STYLES[ticket.status]}`}>
                      {ticket.status.replace('_', ' ')}
                    </Badge>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{CATEGORY_LABELS[ticket.category]}</span>
                    <span>•</span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${PRIORITY_STYLES[ticket.priority]}`}>
                      {ticket.priority}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <IconMessageCircle className="h-3.5 w-3.5" />
                      {ticket.messages.length}
                    </span>
                    <span suppressHydrationWarning>{new Date(ticket.updated_at).toLocaleDateString()}</span>
                  </div>
                </button>
              )
            })}
          </div>

          {selected && (
            <Card className="flex flex-col">
              <CardHeader className="border-b">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">{selected.subject}</CardTitle>
                    <CardDescription className="mt-1">
                      {CATEGORY_LABELS[selected.category]} · Priority: {selected.priority}
                    </CardDescription>
                  </div>
                  <Badge variant="secondary" className={STATUS_STYLES[selected.status]}>
                    {selected.status.replace('_', ' ')}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4 pt-5">
                <div className="space-y-3">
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
                            {isSuper ? 'Super Admin Team' : msg.sender_name || 'Organization Admin'}
                          </span>
                          <span suppressHydrationWarning>{new Date(msg.created_at).toLocaleString()}</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                      </div>
                    )
                  })}
                </div>

                <form onSubmit={handleReply} className="mt-auto space-y-3 border-t pt-4">
                  <Label htmlFor="ticket-reply">Add a follow-up message</Label>
                  <Textarea
                    id="ticket-reply"
                    rows={3}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Share additional details or reply to the Super Admin..."
                    disabled={isPending}
                  />
                  <div className="flex justify-end">
                    <Button type="submit" disabled={isPending || !replyText.trim()} className="gap-2">
                      <IconSend className="h-4 w-4" />
                      Send Reply
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New Request to Super Admin</DialogTitle>
            <DialogDescription>
              Submit a request directly to the platform owner team. You will receive updates in this thread.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Category</Label>
                <Select value={category} onValueChange={(v) => setCategory(v as SupportTicketCategory)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Priority</Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as SupportTicketPriority)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="ticket-subject">Subject</Label>
              <Input
                id="ticket-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Request Pro plan trial or custom domain verification"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="ticket-desc">Details</Label>
              <Textarea
                id="ticket-desc"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain what your organization needs..."
                required
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Submitting...' : 'Submit Request'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
