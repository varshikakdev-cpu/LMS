'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Briefcase, Users, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  createPlacementOpportunityAction,
  togglePlacementOpportunityStatusAction,
} from '@/app/actions/admin/placements'
import type { PlacementOpportunity, RoleType } from '@/lib/career/types'

export function AdminPlacementsClient({
  opportunities,
  optedInStudents,
  applicationCounts,
}: {
  opportunities: PlacementOpportunity[]
  optedInStudents: Array<{
    userId: string
    targetRole: string
    skills: string[]
    portfolioUrl: string
  }>
  applicationCounts: Record<string, number>
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [title, setTitle] = useState('')
  const [company, setCompany] = useState('')
  const [location, setLocation] = useState('Remote / India')
  const [roleType, setRoleType] = useState<RoleType>('internship')
  const [skillsText, setSkillsText] = useState('')
  const [applyUrl, setApplyUrl] = useState('')

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    const targetSkills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    startTransition(async () => {
      const res = await createPlacementOpportunityAction({
        title,
        company,
        location,
        roleType,
        targetSkills,
        applyUrl,
      })
      if (!res.ok) {
        toast.error(res.error || 'Could not create opportunity')
        return
      }
      setTitle('')
      setCompany('')
      setSkillsText('')
      setApplyUrl('')
      toast.success('Placement opportunity published to your academy')
      router.refresh()
    })
  }

  const handleToggle = (id: string, nextStatus: 'open' | 'closed') => {
    startTransition(async () => {
      const res = await togglePlacementOpportunityStatusAction(id, nextStatus)
      if (!res.ok) {
        toast.error(res.error || 'Could not update status')
        return
      }
      toast.success(`Opportunity marked ${nextStatus}`)
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Open Opportunities</p>
            <p className="mt-1 text-2xl font-bold">
              {opportunities.filter((o) => o.status === 'open').length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Opted-In Students</p>
            <p className="mt-1 text-2xl font-bold">{optedInStudents.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Applications / Interviewing</p>
            <p className="mt-1 text-2xl font-bold">
              {(applicationCounts.applied ?? 0) + (applicationCounts.interviewing ?? 0)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Placed Students</p>
            <p className="mt-1 text-2xl font-bold">{applicationCounts.placed ?? 0}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Plus className="h-4 w-4 text-primary" />
            Post Placement / Internship Opportunity
          </CardTitle>
          <CardDescription>
            Shared exclusively with enrolled students inside your organization.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="opp-title">Role Title</Label>
              <Input
                id="opp-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Junior Python Developer Intern"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opp-company">Company / Partner</Label>
              <Input
                id="opp-company"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Acme Tech Pvt Ltd"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opp-location">Location</Label>
              <Input
                id="opp-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opp-type">Role Type</Label>
              <select
                id="opp-type"
                value={roleType}
                onChange={(e) => setRoleType(e.target.value as RoleType)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                <option value="internship">Internship</option>
                <option value="full_time">Full Time</option>
                <option value="apprenticeship">Apprenticeship</option>
                <option value="freelance">Freelance</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opp-skills">Target Skills (comma-separated)</Label>
              <Input
                id="opp-skills"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Python, SQL, REST APIs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="opp-url">Application Link (optional)</Label>
              <Input
                id="opp-url"
                value={applyUrl}
                onChange={(e) => setApplyUrl(e.target.value)}
                placeholder="https://company.com/careers/apply"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Posting...' : 'Post Opportunity'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Briefcase className="h-4 w-4 text-primary" />
              Posted Opportunities ({opportunities.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {opportunities.length === 0 ? (
              <p className="text-muted-foreground">No opportunities posted yet.</p>
            ) : (
              opportunities.map((opp) => (
                <div
                  key={opp.id}
                  className="flex items-center justify-between gap-2 rounded border p-3"
                >
                  <div>
                    <p className="font-semibold text-sm">{opp.title}</p>
                    <p className="text-muted-foreground">
                      {opp.company} · {opp.location}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={opp.status === 'open' ? 'default' : 'secondary'}>
                      {opp.status}
                    </Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isPending}
                      onClick={() =>
                        handleToggle(opp.id, opp.status === 'open' ? 'closed' : 'open')
                      }
                    >
                      {opp.status === 'open' ? 'Close' : 'Reopen'}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-primary" />
              Opted-In Placement Roster ({optedInStudents.length})
            </CardTitle>
            <CardDescription>
              Only students who opted in to placement visibility appear here.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {optedInStudents.length === 0 ? (
              <p className="text-muted-foreground">
                No students have opted in to placement visibility yet.
              </p>
            ) : (
              optedInStudents.map((st) => (
                <div key={st.userId} className="rounded border p-3 space-y-1">
                  <p className="font-semibold text-sm">{st.targetRole}</p>
                  <p className="text-muted-foreground">
                    Skills: {st.skills.length > 0 ? st.skills.join(', ') : 'None listed'}
                  </p>
                  {st.portfolioUrl && (
                    <a
                      href={st.portfolioUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline"
                    >
                      View Portfolio
                    </a>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
