'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Plus, Trash2, Calendar, Mail, Phone, BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  createTenantLead,
  deleteTenantLead,
  updateLeadStage,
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

export function CrmClient({
  initialLeads,
  courses,
}: {
  initialLeads: EducationLeadView[]
  courses: Array<{ courseId: number; title: string }>
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [stageFilter, setStageFilter] = useState<'all' | CrmStage>('all')
  const [search, setSearch] = useState('')
  const [showAdd, setShowAdd] = useState(false)

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [courseId, setCourseId] = useState('')
  const [notes, setNotes] = useState('')

  const filtered = initialLeads.filter((lead) => {
    if (stageFilter !== 'all' && lead.stage !== stageFilter) return false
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
        <Button onClick={() => setShowAdd((v) => !v)} className="gap-1.5">
          <Plus className="h-4 w-4" />
          Add Enquiry
        </Button>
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
          {filtered.map((lead) => (
            <Card key={lead.id}>
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{lead.fullName}</span>
                    <Badge variant="secondary">{STAGE_META[lead.stage]?.label ?? lead.stage}</Badge>
                    <Badge variant="outline">{lead.source}</Badge>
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
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {new Date(lead.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  {lead.notes && (
                    <p className="text-xs text-muted-foreground pt-1">{lead.notes}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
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
          ))}
        </div>
      )}
    </div>
  )
}
