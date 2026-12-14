'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Briefcase,
  Award,
  Bot,
  ExternalLink,
  CheckCircle2,
  Building2,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  saveStudentCareerProfileAction,
  updateOpportunityApplicationAction,
} from '@/app/actions/student/career'
import type {
  ApplicationStage,
  PlacementOpportunity,
  StudentCareerProfile,
} from '@/lib/career/types'

export function StudentCareerClient({
  initialProfile,
  certificates,
  opportunities,
  initialApplications,
}: {
  initialProfile: StudentCareerProfile
  certificates: Array<{
    certificateId: string
    courseTitle: string
    verificationCode: string
    issuedAt: string
  }>
  opportunities: PlacementOpportunity[]
  initialApplications: Record<string, ApplicationStage>
}) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [profile, setProfile] = useState<StudentCareerProfile>(initialProfile)
  const [skillsText, setSkillsText] = useState(initialProfile.skills.join(', '))
  const [applications, setApplications] =
    useState<Record<string, ApplicationStage>>(initialApplications)

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault()
    const skills = skillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 25)

    startTransition(async () => {
      const res = await saveStudentCareerProfileAction({ ...profile, skills })
      if (!res.ok) {
        toast.error(res.error || 'Could not save career profile')
        return
      }
      toast.success('Career profile saved')
      router.refresh()
    })
  }

  const handleStageChange = (opportunityId: string, stage: ApplicationStage) => {
    setApplications((prev) => ({ ...prev, [opportunityId]: stage }))
    startTransition(async () => {
      const res = await updateOpportunityApplicationAction({ opportunityId, stage })
      if (!res.ok) {
        toast.error(res.error || 'Could not update application stage')
        return
      }
      toast.success('Application status updated')
    })
  }

  const targetRoleLabel = profile.targetRole.trim() || 'Junior Software Developer'

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Career Profile & Opt-In */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Briefcase className="h-4 w-4 text-primary" />
              Career &amp; Placement Profile
            </CardTitle>
            <CardDescription>
              Keep your target role, skills, and portfolio up to date. Your profile is private unless you opt in to placement visibility.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveProfile} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="career-role">Target Role</Label>
                <Input
                  id="career-role"
                  value={profile.targetRole}
                  onChange={(e) => setProfile({ ...profile, targetRole: e.target.value })}
                  placeholder="e.g., Full-Stack Python Developer"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="career-headline">Headline</Label>
                <Input
                  id="career-headline"
                  value={profile.headline}
                  onChange={(e) => setProfile({ ...profile, headline: e.target.value })}
                  placeholder="e.g., Final-year CS student building web apps"
                />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="career-skills">Skills (comma-separated)</Label>
                <Input
                  id="career-skills"
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="Python, SQL, Next.js, Data Analysis"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="career-portfolio">Portfolio URL</Label>
                <Input
                  id="career-portfolio"
                  value={profile.portfolioUrl}
                  onChange={(e) => setProfile({ ...profile, portfolioUrl: e.target.value })}
                  placeholder="https://yourportfolio.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="career-github">GitHub / LinkedIn URL</Label>
                <Input
                  id="career-github"
                  value={profile.githubUrl}
                  onChange={(e) => setProfile({ ...profile, githubUrl: e.target.value })}
                  placeholder="https://github.com/username"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="flex items-start gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={profile.placementOptIn}
                    onChange={(e) => setProfile({ ...profile, placementOptIn: e.target.checked })}
                    className="mt-0.5 h-4 w-4 rounded border-input"
                  />
                  <span>
                    Allow my academy placement team to view my target role, skills, and portfolio for job/internship referrals.
                  </span>
                </label>
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" disabled={isPending}>
                  {isPending ? 'Saving...' : 'Save Career Profile'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Aristotle Interview & Resume Prep + Verified Credentials */}
        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Bot className="h-4 w-4 text-primary" />
                Aristotle Career Prep
              </CardTitle>
              <CardDescription>
                Practice mock interviews and refine your project descriptions.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Link
                href={`/dashboard/student/ai-assistant?prompt=${encodeURIComponent(
                  `Conduct a 5-question mock technical & HR interview for a "${targetRoleLabel}" role, one question at a time with feedback.`,
                )}`}
                className={buttonVariants({ size: 'sm', variant: 'outline', className: 'w-full justify-between' })}
              >
                Start Mock Interview <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <Link
                href={`/dashboard/student/ai-assistant?prompt=${encodeURIComponent(
                  `Help me write 3 strong, honest resume project bullet points for a "${targetRoleLabel}" using skills: ${skillsText || 'course projects'}.`,
                )}`}
                className={buttonVariants({ size: 'sm', variant: 'outline', className: 'w-full justify-between' })}
              >
                Draft Resume Bullets <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Award className="h-4 w-4 text-primary" />
                Verified Credentials ({certificates.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {certificates.length === 0 ? (
                <p className="text-muted-foreground">
                  Complete a certified course to showcase verified credentials here.
                </p>
              ) : (
                certificates.map((cert) => (
                  <div
                    key={cert.certificateId}
                    className="flex items-center justify-between gap-2 rounded border p-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate font-medium">{cert.courseTitle}</span>
                    </div>
                    <Link
                      href={`/verify/${cert.verificationCode}`}
                      className="text-primary hover:underline shrink-0"
                    >
                      Verify
                    </Link>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Academy Placement Opportunities */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4 text-primary" />
            Academy Placement &amp; Internship Board
          </CardTitle>
          <CardDescription>
            Opportunities shared by your academy. Track your application progress below.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {opportunities.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No open placement opportunities posted by your academy yet.
            </p>
          ) : (
            <div className="divide-y rounded-lg border">
              {opportunities.map((opp) => (
                <div
                  key={opp.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm">{opp.title}</span>
                      <Badge variant="secondary" className="text-[10px]">
                        {opp.roleType.replace('_', ' ')}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {opp.company} · {opp.location}
                    </p>
                    {opp.targetSkills.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {opp.targetSkills.map((s) => (
                          <Badge key={s} variant="outline" className="text-[10px]">
                            {s}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Application status for ${opp.title}`}
                      value={applications[opp.id] ?? ''}
                      onChange={(e) => {
                        const val = e.target.value as ApplicationStage | ''
                        if (val) handleStageChange(opp.id, val)
                      }}
                      className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="">Track status...</option>
                      <option value="interested">Interested</option>
                      <option value="applied">Applied</option>
                      <option value="interviewing">Interviewing</option>
                      <option value="placed">Placed</option>
                    </select>
                    {opp.applyUrl && (
                      <a
                        href={opp.applyUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ size: 'sm', variant: 'outline' })}
                      >
                        Apply <ExternalLink className="ml-1 h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
