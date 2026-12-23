'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Plus, Trash2, Calendar, Mail, Phone, BookOpen, Download, UserCheck, Clock, Webhook, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  convertLeadToEnrollment,
  createTenantLead,
  deleteTenantLead,
  updateLeadNotes,
  updateLeadStage,
  type CrmStaffOption,
  type CrmStage,
  type EducationLeadView,
} from '@/app/actions/admin/crm'

const STAGE_META: Record<CrmStage, { label: string }> = {
  new_enquiry: { label: 'New Enquiry' },
  contacted: { label: 'Contacted' },
  interested: { label: 'Interested' },
  counselling: { label: 'Counselling' },
  admission_pending: { label: 'Admission Pending' },
  enrolled: { label: 'Enrolled' },
  archived: { label: 'Archived' },
}

const ACTIVE_STAGES: CrmStage[] = [
  'new_enquiry',
  'contacted',
  'interested',
  'counselling',
  'admission_pending',
  'enrolled',
]

function isLeadOverdue(lead: EducationLeadView): boolean {
  if (!lead.followUpAt) return false
  if (lead.stage === 'enrolled' || lead.stage === 'archived') return false
  return new Date(lead.followUpAt).getTime() < Date.now()
}

export function CrmClient({
  initialLeads,
  staffMembers,
  courses,
}: {
  initialLeads: EducationLeadView[]
  staffMembers: CrmStaffOption[]
  courses: Array<{ courseId: number; title: string }>
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [stageFilter, setStageFilter] = useState<'all' | 'overdue' | CrmStage>('all')
  const [search, setSearch] = useState('')
  const [showAdd, setShowAdd] = useState(false)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [courseId, setCourseId] = useState('')
  const [notes, setNotes] = useState('')

  const [selectedLead, setSelectedLead] = useState<EducationLeadView | null>(null)
  const [editNotes, setEditNotes] = useState('')
  const [editFollowUp, setEditFollowUp] = useState('')
  const [editCounselling, setEditCounselling] = useState('')
  const [editAssignedTo, setEditAssignedTo] = useState('')

  const overdueCount = initialLeads.filter(isLeadOverdue).length

  const filtered = initialLeads.filter((lead) => {
    if (stageFilter === 'overdue') {
      if (!isLeadOverdue(lead)) return false
    } else if (stageFilter !== 'all' && lead.stage !== stageFilter) {
      return false
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return (
        lead.fullName.toLowerCase().includes(q) ||
        lead.email.toLowerCase().includes(q) ||
        (lead.phone ?? '').toLowerCase().includes(q)
      )
    }
    return true
  })

  const openLeadDetail = (lead: EducationLeadView) => {
    setSelectedLead(lead)
    setEditNotes(lead.notes ?? '')
    setEditFollowUp(lead.followUpAt ? lead.followUpAt.slice(0, 16) : '')
    setEditCounselling(lead.counsellingAt ? lead.counsellingAt.slice(0, 16) : '')
    setEditAssignedTo(lead.assignedTo ?? '')
  }

  const handleExportCsv = () => {
    const headers = ['Name', 'Email', 'Phone', 'Stage', 'Course', 'Assigned To', 'Source', 'Follow Up', 'Created']
    const rows = filtered.map((l) => [
      l.fullName,
      l.email,
      l.phone ?? '',
      STAGE_META[l.stage]?.label ?? l.stage,
      l.courseTitle ?? '',
      l.assignedToName ?? '',
      l.source,
      l.followUpAt ?? '',
      l.createdAt,
    ])
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `crm-enquiries-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await createTenantLead({
        fullName,
        email,
        phone: phone || undefined,
        courseId: courseId ? Number(courseId) : null,
        notes: notes || undefined,
      })
      if (!res.ok) {
        toast.error(res.error || 'Could not add enquiry')
        return
      }
      toast.success('Enquiry added to pipeline')
      setFullName('')
      setEmail('')
      setPhone('')
      setCourseId('')
      setNotes('')
      setShowAdd(false)
      router.refresh()
    })
  }

  const handleSaveDetail = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedLead) return
    startTransition(async () => {
      const res = await updateLeadNotes({
        leadId: selectedLead.id,
        notes: editNotes,
        followUpAt: editFollowUp ? new Date(editFollowUp).toISOString() : null,
        counsellingAt: editCounselling ? new Date(editCounselling).toISOString() : null,
        assignedTo: editAssignedTo || null,
      })
      if (!res.ok) {
        toast.error(res.error || 'Failed to update enquiry')
        return
      }
      toast.success('Enquiry updated')
      setSelectedLead(null)
      router.refresh()
    })
  }

  const handleConvert = (leadId: string) => {
    startTransition(async () => {
      const res = await convertLeadToEnrollment(leadId)
      if (!res.ok) {
        toast.error(res.error || 'Failed to convert lead')
        return
      }
      toast.success(
        res.outcome === 'enrolled'
          ? 'Existing student enrolled and stage updated'
          : 'Student invitation created and marked enrolled',
      )
      setSelectedLead(null)
      router.refresh()
    })
  }

  const handleStageChange = (leadId: string, nextStage: CrmStage) => {
    startTransition(async () => {
      const res = await updateLeadStage(leadId, nextStage)
      if (!res.ok) {
        toast.error(res.error || 'Failed to update stage')
        return
      }
      toast.success(`Moved to ${STAGE_META[nextStage].label}`)
      router.refresh()
    })
  }

  const handleDelete = (leadId: string) => {
    startTransition(async () => {
      const res = await deleteTenantLead(leadId)
      if (!res.ok) {
        toast.error(res.error || 'Failed to delete lead')
        return
      }
      toast.success('Lead removed')
      router.refresh()
    })
  }

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Education CRM &amp; Admissions</h1>
          <p className="text-sm text-muted-foreground">
            Track student enquiries from first contact through counselling and enrollment.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={handleExportCsv} className="gap-1.5">
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button onClick={() => setShowAdd((v) => !v)} className="gap-1.5">
            <Plus className="h-4 w-4" />
            Add Enquiry
          </Button>
        </div>
      </div>

      {/* Stage summary pills */}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={stageFilter === 'all' ? 'default' : 'outline'}
          onClick={() => setStageFilter('all')}
        >
          All ({initialLeads.length})
        </Button>
        <Button
          size="sm"
          variant={stageFilter === 'overdue' ? 'destructive' : 'outline'}
          onClick={() => setStageFilter('overdue')}
        >
          Overdue Follow-ups ({overdueCount})
        </Button>
        {ACTIVE_STAGES.map((stage) => {
          const count = initialLeads.filter((l) => l.stage === stage).length
          return (
            <Button
              key={stage}
              size="sm"
              variant={stageFilter === stage ? 'default' : 'outline'}
              onClick={() => setStageFilter(stage)}
            >
              {STAGE_META[stage].label} ({count})
            </Button>
          )
        })}
      </div>

      {showAdd && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">New Student Enquiry</CardTitle>
            <CardDescription>Log a prospective student lead into your admissions pipeline.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAdd} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="crm-name">Full Name</Label>
                <Input
                  id="crm-name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Student name"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="crm-email">Email</Label>
                <Input
                  id="crm-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@example.com"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="crm-phone">Phone / WhatsApp</Label>
                <Input
                  id="crm-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="crm-course">Interested Course</Label>
                <select
                  id="crm-course"
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="">General / Undecided</option>
                  {courses.map((c) => (
                    <option key={c.courseId} value={c.courseId}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="crm-notes">Notes</Label>
                <Textarea
                  id="crm-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Counselling notes, fee discussion, batch preference..."
                  rows={2}
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isPending}>
                  Save Enquiry
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center gap-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, email, or phone..."
          className="max-w-sm"
        />
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No enquiries match the selected filter.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3">
          {filtered.map((lead) => {
            const overdue = isLeadOverdue(lead)
            return (
              <Card key={lead.id}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">{lead.fullName}</span>
                      <Badge variant="secondary">{STAGE_META[lead.stage]?.label ?? lead.stage}</Badge>
                      <Badge variant="outline">{lead.source}</Badge>
                      {overdue && <Badge variant="destructive">Follow-up Overdue</Badge>}
                      {lead.assignedToName && (
                        <Badge variant="outline" className="gap-1">
                          <UserCheck className="h-3 w-3" />
                          {lead.assignedToName}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5" />
                        {lead.email}
                      </span>
                      {lead.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" />
                          {lead.phone}
                        </span>
                      )}
                      {lead.courseTitle && (
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="h-3.5 w-3.5" />
                          {lead.courseTitle}
                        </span>
                      )}
                      {lead.followUpAt && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          Follow-up: {new Date(lead.followUpAt).toLocaleString()}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {new Date(lead.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    {lead.notes && (
                      <p className="text-xs text-muted-foreground pt-1 whitespace-pre-line">{lead.notes}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button type="button" size="sm" variant="outline" onClick={() => openLeadDetail(lead)}>
                      Manage
                    </Button>
                    <select
                      aria-label={`Stage for ${lead.fullName}`}
                      value={lead.stage}
                      disabled={isPending}
                      onChange={(e) => handleStageChange(lead.id, e.target.value as CrmStage)}
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      {Object.entries(STAGE_META).map(([key, meta]) => (
                        <option key={key} value={key}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isPending}
                      onClick={() => handleDelete(lead.id)}
                      aria-label={`Delete ${lead.fullName}`}
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Lead Detail & Conversion Dialog */}
      <Dialog open={Boolean(selectedLead)} onOpenChange={(o) => !o && setSelectedLead(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{selectedLead?.fullName}</DialogTitle>
            <DialogDescription>{selectedLead?.email}</DialogDescription>
          </DialogHeader>
          {selectedLead && (
            <form onSubmit={handleSaveDetail} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="detail-staff">Assigned Staff</Label>
                  <select
                    id="detail-staff"
                    value={editAssignedTo}
                    onChange={(e) => setEditAssignedTo(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    <option value="">Unassigned</option>
                    {staffMembers.map((s) => (
                      <option key={s.userId} value={s.userId}>
                        {s.name} ({s.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="detail-followup">Follow-up Date/Time</Label>
                  <Input
                    id="detail-followup"
                    type="datetime-local"
                    value={editFollowUp}
                    onChange={(e) => setEditFollowUp(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="detail-counselling">Counselling Session</Label>
                  <Input
                    id="detail-counselling"
                    type="datetime-local"
                    value={editCounselling}
                    onChange={(e) => setEditCounselling(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="detail-notes">Notes &amp; Communication Log</Label>
                <Textarea
                  id="detail-notes"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  rows={4}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {selectedLead.stage !== 'enrolled' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isPending}
                    onClick={() => handleConvert(selectedLead.id)}
                  >
                    Convert to Enrolled
                  </Button>
                ) : (
                  <Badge variant="default">Already Enrolled</Badge>
                )}
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => setSelectedLead(null)}>
                    Close
                  </Button>
                  <Button type="submit" disabled={isPending}>
                    Save Changes
                  </Button>
                </div>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Card className="border-border">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Telecalling &amp; WhatsApp Automation (Planle CRM &amp; Webhooks)
              </CardTitle>
              <CardDescription className="mt-1">
                Stream real-time events (<code className="text-xs">enrollment.created</code>,{' '}
                <code className="text-xs">payment.succeeded</code>,{' '}
                <code className="text-xs">payment.failed</code>) to Planle CRM or automation tools for instant admissions calls and WhatsApp follow-ups.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/dashboard/admin/settings/webhooks">
                <Button size="sm" variant="outline">
                  <Webhook className="h-3.5 w-3.5 mr-1.5" />
                  Configure Webhooks
                </Button>
              </Link>
              <a href="https://crm.planle.com/" target="_blank" rel="noopener noreferrer">
                <Button size="sm" variant="secondary">
                  <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                  Open Planle CRM
                </Button>
              </a>
            </div>
          </div>
        </CardHeader>
      </Card>
    </div>
  )
}
