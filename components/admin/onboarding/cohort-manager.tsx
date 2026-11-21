'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  IconUsersGroup,
  IconPlus,
  IconBook,
  IconArchive,
  IconUserCheck,
  IconLoader2,
  IconCheck,
  IconAlertTriangle,
} from '@tabler/icons-react'
import type { TenantCohort } from '@/lib/onboarding/types'
import {
  createCohortAction,
  assignCourseToCohortAction,
  archiveCohortAction,
} from '@/app/actions/admin/onboarding'

interface CohortManagerProps {
  cohorts: TenantCohort[]
  availableCourses: Array<{ courseId: number; title: string }>
  onCohortUpdated?: () => void
}

export function CohortManager({
  cohorts: initialCohorts,
  availableCourses,
  onCohortUpdated,
}: CohortManagerProps) {
  const [cohorts, setCohorts] = useState<TenantCohort[]>(initialCohorts)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [showAssignCourseModal, setShowAssignCourseModal] = useState<string | null>(null)

  // Create form state
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [academicPeriod, setAcademicPeriod] = useState('')
  const [description, setDescription] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Course assign state
  const [selectedCourseId, setSelectedCourseId] = useState<number>(availableCourses[0]?.courseId ?? 0)

  const handleCreateCohort = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const res = await createCohortAction({
        name,
        code,
        academicPeriod: academicPeriod || undefined,
        description: description || undefined,
      })

      if (!res.ok || !res.cohort) {
        setErrorMsg(res.error || 'Failed to create cohort')
        setLoading(false)
        return
      }

      setCohorts([res.cohort, ...cohorts])
      setShowCreateModal(false)
      setName('')
      setCode('')
      setAcademicPeriod('')
      setDescription('')
      setSuccessMsg(`Cohort '${res.cohort.name}' created successfully`)
      onCohortUpdated?.()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error creating cohort')
    } finally {
      setLoading(false)
    }
  }

  const handleAssignCourse = async (cohortId: string) => {
    if (!selectedCourseId) return
    setLoading(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const res = await assignCourseToCohortAction({ cohortId, courseId: selectedCourseId })
      if (!res.ok) {
        setErrorMsg(res.error || 'Failed to assign course to cohort')
        setLoading(false)
        return
      }

      setSuccessMsg(
        `Course assigned successfully. Enrolled ${res.enrolledCount} new student(s) (${res.alreadyEnrolledCount} previously enrolled).`
      )
      setShowAssignCourseModal(null)
      onCohortUpdated?.()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error assigning course')
    } finally {
      setLoading(false)
    }
  }

  const handleArchiveCohort = async (cohortId: string) => {
    if (!confirm('Are you sure you want to archive this cohort? Historical enrollment records will be preserved.')) return

    try {
      const res = await archiveCohortAction({ cohortId })
      if (!res.ok) {
        alert(res.error || 'Failed to archive cohort')
        return
      }

      setCohorts(cohorts.map((c) => (c.id === cohortId ? { ...c, status: 'archived' } : c)))
      onCohortUpdated?.()
    } catch {
      alert('Error archiving cohort')
    }
  }

  return (
    <Card className="border border-border/80 shadow-sm">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-lg font-bold flex items-center gap-2">
              <IconUsersGroup className="h-5 w-5 text-primary" />
              Academic Cohort Management
            </CardTitle>
            <CardDescription className="text-xs">
              Organize students into academic periods, track group attendance, and distribute courses to entire cohorts.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setShowCreateModal(true)} className="gap-1.5 text-xs">
            <IconPlus className="h-4 w-4" />
            Create Cohort
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {successMsg && (
          <div className="p-3 bg-success/10 border border-success/20 rounded-md text-success text-xs flex items-center gap-2">
            <IconCheck className="h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-md text-destructive text-xs flex items-center gap-2">
            <IconAlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Cohort Grid */}
        {cohorts.length === 0 ? (
          <div className="text-center py-8 border border-dashed rounded-lg bg-secondary/10">
            <IconUsersGroup className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
            <div className="text-sm font-semibold">No Academic Cohorts Found</div>
            <div className="text-xs text-muted-foreground mt-0.5">
              Create your first cohort to organize students and assign curriculum in bulk.
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {cohorts.map((cohort) => (
              <div
                key={cohort.id}
                className={`p-4 rounded-lg border flex flex-col justify-between transition-all ${
                  cohort.status === 'archived'
                    ? 'bg-secondary/20 border-border/50 opacity-60'
                    : 'bg-card border-border hover:border-primary/50'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div>
                      <div className="font-semibold text-sm text-foreground">{cohort.name}</div>
                      <div className="text-xs text-primary font-mono">{cohort.code}</div>
                    </div>
                    <span
                      className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full ${
                        cohort.status === 'active'
                          ? 'bg-success/10 text-success'
                          : 'bg-secondary text-muted-foreground'
                      }`}
                    >
                      {cohort.status}
                    </span>
                  </div>

                  {cohort.academicPeriod && (
                    <div className="text-xs text-muted-foreground mb-2">Term: {cohort.academicPeriod}</div>
                  )}

                  {cohort.description && (
                    <div className="text-xs text-muted-foreground line-clamp-2 mb-3">{cohort.description}</div>
                  )}

                  <div className="grid grid-cols-3 gap-2 py-2 border-t border-border/50 text-center text-xs">
                    <div>
                      <div className="font-bold text-foreground">{cohort.memberCount ?? 0}</div>
                      <div className="text-[10px] text-muted-foreground">Learners</div>
                    </div>
                    <div>
                      <div className="font-bold text-foreground">{cohort.instructorCount ?? 0}</div>
                      <div className="text-[10px] text-muted-foreground">Instructors</div>
                    </div>
                    <div>
                      <div className="font-bold text-foreground">{cohort.courseCount ?? 0}</div>
                      <div className="text-[10px] text-muted-foreground">Courses</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-border/50 mt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setShowAssignCourseModal(cohort.id)
                      setSelectedCourseId(availableCourses[0]?.courseId ?? 0)
                    }}
                    className="text-xs gap-1 h-7 px-2"
                    disabled={cohort.status === 'archived' || availableCourses.length === 0}
                  >
                    <IconBook className="h-3.5 w-3.5" />
                    Assign Course
                  </Button>

                  {cohort.status === 'active' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleArchiveCohort(cohort.id)}
                      className="text-xs text-muted-foreground hover:text-destructive h-7 px-2"
                      title="Archive Cohort"
                    >
                      <IconArchive className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Create Modal */}
        {showCreateModal && (
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <Card className="w-full max-w-md border shadow-lg">
              <CardHeader>
                <CardTitle className="text-base font-bold">Create Academic Cohort</CardTitle>
                <CardDescription className="text-xs">
                  Create a new student group for institutional batch enrollment.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateCohort} className="space-y-3">
                  <div>
                    <label className="text-xs font-medium">Cohort Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Computer Science - Year 1"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full h-8 text-xs px-2.5 rounded border bg-background mt-1"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium">Cohort Code *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. CS-2026-FALL"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="w-full h-8 text-xs px-2.5 rounded border bg-background mt-1 uppercase font-mono"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium">Academic Period (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. Fall 2026 / Semester 1"
                      value={academicPeriod}
                      onChange={(e) => setAcademicPeriod(e.target.value)}
                      className="w-full h-8 text-xs px-2.5 rounded border bg-background mt-1"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium">Description (Optional)</label>
                    <textarea
                      placeholder="Brief notes regarding curriculum or cohort schedule"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      rows={2}
                      className="w-full text-xs p-2.5 rounded border bg-background mt-1"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowCreateModal(false)}
                      disabled={loading}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" disabled={loading} className="gap-1.5">
                      {loading && <IconLoader2 className="h-3.5 w-3.5 animate-spin" />}
                      Create Cohort
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Assign Course Modal */}
        {showAssignCourseModal && (
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <Card className="w-full max-w-md border shadow-lg">
              <CardHeader>
                <CardTitle className="text-base font-bold">Group Course Assignment</CardTitle>
                <CardDescription className="text-xs">
                  Authoritatively enroll all active members of this cohort into an institutional course.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-xs font-medium">Select Institutional Course:</label>
                  <select
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(Number(e.target.value))}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 py-1 text-xs text-foreground mt-1.5"
                  >
                    {availableCourses.map((crs) => (
                      <option key={crs.courseId} value={crs.courseId}>
                        {crs.title} (ID: {crs.courseId})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-[11px] text-muted-foreground p-2.5 bg-secondary/30 rounded border">
                  Enrolls all active students via <code>admin_grant</code> entitlements. Students already enrolled will
                  retain their historical progress and are not duplicated.
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAssignCourseModal(null)}
                    disabled={loading}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleAssignCourse(showAssignCourseModal)}
                    disabled={loading || !selectedCourseId}
                    className="gap-1.5"
                  >
                    {loading && <IconLoader2 className="h-3.5 w-3.5 animate-spin" />}
                    Confirm Assignment
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
