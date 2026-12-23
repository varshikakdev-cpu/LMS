'use client'

import { useCallback, useState, useTransition } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import {
  IconPlus,
  IconGripVertical,
  IconChevronDown,
  IconChevronRight,
  IconPencil,
  IconTrash,
  IconVideo,
  IconBook,
  IconFileText,
  IconArrowUp,
  IconArrowDown,
  IconEye,
  IconFolderPlus,
  IconArrowsTransferDown,
  IconUpload,
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ContentStatusBadge } from '@/components/teacher/content-status-badge'
import { LessonPreviewToggle } from '@/components/teacher/lesson-preview-toggle'
import { BulkImportModal } from './bulk-import-modal'
import {
  createModule,
  updateModule,
  deleteModule,
  reorderCurriculum,
} from '@/app/actions/teacher/modules'
import type {
  CourseModule,
  ModuleLessonSummary,
  ModuleWithLessons,
  ModuleStatus,
  ModuleUnlockType,
} from '@/lib/curriculum/modules'
import { toast } from 'sonner'

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface CurriculumBuilderProps {
  courseId: number
  initialModules: ModuleWithLessons[]
  initialUnassignedLessons: ModuleLessonSummary[]
}

interface ModuleFormData {
  title: string
  description: string
  status: ModuleStatus
  unlock_type: ModuleUnlockType
  unlock_at: string
}

const EMPTY_MODULE_FORM: ModuleFormData = {
  title: '',
  description: '',
  status: 'published',
  unlock_type: 'immediate',
  unlock_at: '',
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function getLessonTypeIcon(lesson: ModuleLessonSummary) {
  if (lesson.video_url) return <IconVideo className="h-3.5 w-3.5" />
  if (lesson.content) return <IconBook className="h-3.5 w-3.5" />
  return <IconFileText className="h-3.5 w-3.5" />
}

/* ------------------------------------------------------------------ */
/*  Main Component                                                     */
/* ------------------------------------------------------------------ */

export function CurriculumBuilder({
  courseId,
  initialModules,
  initialUnassignedLessons,
}: CurriculumBuilderProps) {
  const t = useTranslations('dashboard.teacher.manageCourse.curriculumBuilder')
  const tStatus = useTranslations('dashboard.teacher.manageCourse.status')
  const [isPending, startTransition] = useTransition()

  // Local state mirrors server state for optimistic UI
  const [modules, setModules] = useState<ModuleWithLessons[]>(initialModules)
  const [unassignedLessons, setUnassignedLessons] = useState<ModuleLessonSummary[]>(initialUnassignedLessons)
  const [expandedModules, setExpandedModules] = useState<Set<string>>(
    () => new Set(initialModules.map((m) => m.id))
  )

  // Module create/edit dialog
  const [moduleDialogOpen, setModuleDialogOpen] = useState(false)
  const [editingModule, setEditingModule] = useState<CourseModule | null>(null)
  const [moduleForm, setModuleForm] = useState<ModuleFormData>(EMPTY_MODULE_FORM)

  // Delete confirmation
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deletingModule, setDeletingModule] = useState<ModuleWithLessons | null>(null)

  // Move lesson dialog
  const [moveLessonDialogOpen, setMoveLessonDialogOpen] = useState(false)
  const [movingLesson, setMovingLesson] = useState<{ lesson: ModuleLessonSummary; fromModuleId: string | null } | null>(null)
  const [moveTargetModuleId, setMoveTargetModuleId] = useState<string>('__unassigned__')
  const [bulkImportOpen, setBulkImportOpen] = useState(false)

  /* ---- Toggle module expansion ---- */
  const toggleModule = useCallback((moduleId: string) => {
    setExpandedModules((prev) => {
      const next = new Set(prev)
      if (next.has(moduleId)) next.delete(moduleId)
      else next.add(moduleId)
      return next
    })
  }, [])

  /* ---- Module CRUD ---- */
  const openCreateModuleDialog = () => {
    setEditingModule(null)
    setModuleForm(EMPTY_MODULE_FORM)
    setModuleDialogOpen(true)
  }

  const openEditModuleDialog = (mod: CourseModule) => {
    setEditingModule(mod)
    setModuleForm({
      title: mod.title,
      description: mod.description ?? '',
      status: mod.status,
      unlock_type: mod.unlock_type,
      unlock_at: mod.unlock_at ?? '',
    })
    setModuleDialogOpen(true)
  }

  const handleModuleSubmit = () => {
    if (!moduleForm.title.trim()) {
      toast.error(t('titleRequired'))
      return
    }
    startTransition(async () => {
      try {
        if (editingModule) {
          const result = await updateModule(courseId, editingModule.id, {
            title: moduleForm.title.trim(),
            description: moduleForm.description.trim() || null,
            status: moduleForm.status,
            unlock_type: moduleForm.unlock_type,
            unlock_at: moduleForm.unlock_at || null,
          })
          if (!result.success) throw new Error(result.error)

          setModules((prev) =>
            prev.map((m) =>
              m.id === editingModule.id
                ? { ...m, title: moduleForm.title.trim(), description: moduleForm.description.trim() || null, status: moduleForm.status, unlock_type: moduleForm.unlock_type, unlock_at: moduleForm.unlock_at || null }
                : m
            )
          )
          toast.success(t('moduleUpdated'))
        } else {
          const result = await createModule(courseId, {
            title: moduleForm.title.trim(),
            description: moduleForm.description.trim() || null,
            status: moduleForm.status,
            unlock_type: moduleForm.unlock_type,
            unlock_at: moduleForm.unlock_at || null,
          })
          if (!result.success) throw new Error(result.error)

          const newMod = (result.data as { module: CourseModule }).module
          setModules((prev) => [...prev, { ...newMod, lessons: [] }])
          setExpandedModules((prev) => new Set([...prev, newMod.id]))
          toast.success(t('moduleCreated'))
        }
        setModuleDialogOpen(false)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('actionFailed'))
      }
    })
  }

  const openDeleteModuleDialog = (mod: ModuleWithLessons) => {
    setDeletingModule(mod)
    setDeleteDialogOpen(true)
  }

  const handleDeleteModule = () => {
    if (!deletingModule) return
    startTransition(async () => {
      try {
        const result = await deleteModule(courseId, deletingModule.id)
        if (!result.success) throw new Error(result.error)

        // Move lessons to unassigned
        setUnassignedLessons((prev) => [
          ...prev,
          ...deletingModule.lessons.map((l) => ({ ...l, module_id: null })),
        ])
        setModules((prev) => prev.filter((m) => m.id !== deletingModule.id))
        setDeleteDialogOpen(false)
        toast.success(t('moduleDeleted'))
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t('actionFailed'))
      }
    })
  }

  /* ---- Reordering ---- */
  const moveModuleUp = (index: number) => {
    if (index === 0) return
    startTransition(async () => {
      const newModules = [...modules]
      const temp = newModules[index]
      newModules[index] = newModules[index - 1]
      newModules[index - 1] = temp
      setModules(newModules)

      try {
        const result = await reorderCurriculum(courseId, {
          modules: newModules.map((m, i) => ({ id: m.id, sequence: i + 1 })),
        })
        if (!result.success) throw new Error(result.error)
      } catch (err) {
        setModules(modules) // rollback
        toast.error(err instanceof Error ? err.message : t('reorderFailed'))
      }
    })
  }

  const moveModuleDown = (index: number) => {
    if (index === modules.length - 1) return
    startTransition(async () => {
      const newModules = [...modules]
      const temp = newModules[index]
      newModules[index] = newModules[index + 1]
      newModules[index + 1] = temp
      setModules(newModules)

      try {
        const result = await reorderCurriculum(courseId, {
          modules: newModules.map((m, i) => ({ id: m.id, sequence: i + 1 })),
        })
        if (!result.success) throw new Error(result.error)
      } catch (err) {
        setModules(modules) // rollback
        toast.error(err instanceof Error ? err.message : t('reorderFailed'))
      }
    })
  }

  const moveLessonUp = (moduleId: string | null, lessonIndex: number) => {
    if (lessonIndex === 0) return

    if (moduleId === null) {
      // Unassigned lessons
      startTransition(async () => {
        const newLessons = [...unassignedLessons]
        const temp = newLessons[lessonIndex]
        newLessons[lessonIndex] = newLessons[lessonIndex - 1]
        newLessons[lessonIndex - 1] = temp
        setUnassignedLessons(newLessons)

        try {
          const result = await reorderCurriculum(courseId, {
            lessons: newLessons.map((l, i) => ({ id: l.id, moduleId: null, sequence: i + 1 })),
          })
          if (!result.success) throw new Error(result.error)
        } catch (err) {
          setUnassignedLessons(unassignedLessons)
          toast.error(err instanceof Error ? err.message : t('reorderFailed'))
        }
      })
    } else {
      startTransition(async () => {
        const newModules = modules.map((m) => {
          if (m.id !== moduleId) return m
          const newLessons = [...m.lessons]
          const temp = newLessons[lessonIndex]
          newLessons[lessonIndex] = newLessons[lessonIndex - 1]
          newLessons[lessonIndex - 1] = temp
          return { ...m, lessons: newLessons }
        })
        setModules(newModules)

        const targetMod = newModules.find((m) => m.id === moduleId)
        try {
          const result = await reorderCurriculum(courseId, {
            lessons: targetMod!.lessons.map((l, i) => ({ id: l.id, moduleId, sequence: i + 1 })),
          })
          if (!result.success) throw new Error(result.error)
        } catch (err) {
          setModules(modules)
          toast.error(err instanceof Error ? err.message : t('reorderFailed'))
        }
      })
    }
  }

  const moveLessonDown = (moduleId: string | null, lessonIndex: number) => {
    const lessons = moduleId
      ? modules.find((m) => m.id === moduleId)?.lessons ?? []
      : unassignedLessons
    if (lessonIndex >= lessons.length - 1) return

    if (moduleId === null) {
      startTransition(async () => {
        const newLessons = [...unassignedLessons]
        const temp = newLessons[lessonIndex]
        newLessons[lessonIndex] = newLessons[lessonIndex + 1]
        newLessons[lessonIndex + 1] = temp
        setUnassignedLessons(newLessons)

        try {
          const result = await reorderCurriculum(courseId, {
            lessons: newLessons.map((l, i) => ({ id: l.id, moduleId: null, sequence: i + 1 })),
          })
          if (!result.success) throw new Error(result.error)
        } catch (err) {
          setUnassignedLessons(unassignedLessons)
          toast.error(err instanceof Error ? err.message : t('reorderFailed'))
        }
      })
    } else {
      startTransition(async () => {
        const newModules = modules.map((m) => {
          if (m.id !== moduleId) return m
          const newLessons = [...m.lessons]
          const temp = newLessons[lessonIndex]
          newLessons[lessonIndex] = newLessons[lessonIndex + 1]
          newLessons[lessonIndex + 1] = temp
          return { ...m, lessons: newLessons }
        })
        setModules(newModules)

        const targetMod = newModules.find((m) => m.id === moduleId)
        try {
          const result = await reorderCurriculum(courseId, {
            lessons: targetMod!.lessons.map((l, i) => ({ id: l.id, moduleId, sequence: i + 1 })),
          })
          if (!result.success) throw new Error(result.error)
        } catch (err) {
          setModules(modules)
          toast.error(err instanceof Error ? err.message : t('reorderFailed'))
        }
      })
    }
  }

  /* ---- Move lesson between modules ---- */
  const openMoveLessonDialog = (lesson: ModuleLessonSummary, fromModuleId: string | null) => {
    setMovingLesson({ lesson, fromModuleId })
    setMoveTargetModuleId('__unassigned__')
    setMoveLessonDialogOpen(true)
  }

  const handleMoveLesson = () => {
    if (!movingLesson) return
    const { lesson, fromModuleId } = movingLesson
    const targetId = moveTargetModuleId === '__unassigned__' ? null : moveTargetModuleId

    if (targetId === fromModuleId) {
      setMoveLessonDialogOpen(false)
      return
    }

    const prevModules = modules
    const prevUnassigned = unassignedLessons
    const targetSequence =
      (targetId
        ? modules.find((m) => m.id === targetId)?.lessons.length ?? 0
        : unassignedLessons.length) + 1

    startTransition(async () => {
      try {
        // Remove from source
        if (fromModuleId) {
          setModules((prev) =>
            prev.map((m) =>
              m.id === fromModuleId
                ? { ...m, lessons: m.lessons.filter((l) => l.id !== lesson.id) }
                : m
            )
          )
        } else {
          setUnassignedLessons((prev) => prev.filter((l) => l.id !== lesson.id))
        }

        // Add to target
        const movedLesson = { ...lesson, module_id: targetId, sequence: targetSequence }
        if (targetId) {
          setModules((prev) =>
            prev.map((m) =>
              m.id === targetId
                ? { ...m, lessons: [...m.lessons, movedLesson] }
                : m
            )
          )
        } else {
          setUnassignedLessons((prev) => [...prev, movedLesson])
        }

        const result = await reorderCurriculum(courseId, {
          lessons: [{ id: lesson.id, moduleId: targetId, sequence: targetSequence }],
        })
        if (!result.success) throw new Error(result.error)

        setMoveLessonDialogOpen(false)
        toast.success(t('lessonMoved'))
      } catch (err) {
        setModules(prevModules)
        setUnassignedLessons(prevUnassigned)
        toast.error(err instanceof Error ? err.message : t('actionFailed'))
      }
    })
  }

  const handleBulkImported = (created: ModuleLessonSummary[]) => {
    if (created.length === 0) return
    const byModule = new Map<string, ModuleLessonSummary[]>()
    const loose: ModuleLessonSummary[] = []
    for (const item of created) {
      if (item.module_id) {
        const list = byModule.get(item.module_id) ?? []
        list.push(item)
        byModule.set(item.module_id, list)
      } else {
        loose.push(item)
      }
    }
    if (byModule.size > 0) {
      setModules((prev) =>
        prev.map((m) =>
          byModule.has(m.id)
            ? { ...m, lessons: [...m.lessons, ...(byModule.get(m.id) ?? [])] }
            : m,
        ),
      )
      setExpandedModules((prev) => {
        const next = new Set(prev)
        for (const id of byModule.keys()) next.add(id)
        return next
      })
    }
    if (loose.length > 0) {
      setUnassignedLessons((prev) => [...prev, ...loose])
    }
  }

  /* ---- Render ---- */
  const totalLessons = modules.reduce((acc, m) => acc + m.lessons.length, 0) + unassignedLessons.length

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">{t('title')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('summary', { modules: modules.length, lessons: totalLessons })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" className="gap-2" onClick={() => setBulkImportOpen(true)}>
            <IconUpload className="h-3.5 w-3.5" />
            Bulk Upload
          </Button>
          <Button size="sm" variant="outline" className="gap-2" onClick={openCreateModuleDialog}>
            <IconFolderPlus className="h-3.5 w-3.5" />
            {t('addModule')}
          </Button>
          <Link href={`/dashboard/teacher/courses/${courseId}/lessons/new`}>
            <Button size="sm" className="gap-2">
              <IconPlus className="h-3.5 w-3.5" />
              {t('addLesson')}
            </Button>
          </Link>
        </div>
      </div>

      {/* Module List */}
      {modules.map((mod, modIndex) => (
        <Card key={mod.id} className="overflow-hidden">
          <Collapsible open={expandedModules.has(mod.id)} onOpenChange={() => toggleModule(mod.id)}>
            {/* Module Header */}
            <div className="flex items-center gap-2 px-4 py-3 bg-muted/30 border-b">
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={isPending || modIndex === 0}
                  onClick={() => moveModuleUp(modIndex)}
                  aria-label={t('moveUp')}
                >
                  <IconArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={isPending || modIndex === modules.length - 1}
                  onClick={() => moveModuleDown(modIndex)}
                  aria-label={t('moveDown')}
                >
                  <IconArrowDown className="h-3.5 w-3.5" />
                </Button>
              </div>

              <CollapsibleTrigger className="flex items-center gap-2 flex-1 min-w-0 text-left hover:text-brand-text transition-colors">
                {expandedModules.has(mod.id) ? (
                  <IconChevronDown className="h-4 w-4 shrink-0" />
                ) : (
                  <IconChevronRight className="h-4 w-4 shrink-0" />
                )}
                <span className="font-semibold truncate">{mod.title}</span>
                <Badge variant="secondary" className="text-[10px] shrink-0">
                  {t('lessonCount', { count: mod.lessons.length })}
                </Badge>
              </CollapsibleTrigger>

              <div className="flex items-center gap-1.5 shrink-0">
                <ContentStatusBadge status={mod.status} label={tStatus(mod.status)} />
                {mod.unlock_type !== 'immediate' && (
                  <Badge variant="outline" className="text-[10px]">
                    {t(`unlock.${mod.unlock_type}`)}
                  </Badge>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button variant="ghost" size="icon" className="h-7 w-7" />}
                  >
                    <IconGripVertical className="h-3.5 w-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => openEditModuleDialog(mod)}>
                      <IconPencil className="h-4 w-4 mr-2" />
                      {t('editModule')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      render={<Link href={`/dashboard/teacher/courses/${courseId}/lessons/new?module_id=${mod.id}`} />}
                    >
                      <IconPlus className="h-4 w-4 mr-2" />
                      {t('addLessonToModule')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-destructive"
                      onClick={() => openDeleteModuleDialog(mod)}
                    >
                      <IconTrash className="h-4 w-4 mr-2" />
                      {t('deleteModule')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Lessons inside module */}
            <CollapsibleContent>
              {mod.lessons.length === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-muted-foreground">
                  {t('emptyModule')}
                  <div className="mt-2">
                    <Link href={`/dashboard/teacher/courses/${courseId}/lessons/new?module_id=${mod.id}`}>
                      <Button variant="outline" size="sm" className="gap-1.5">
                        <IconPlus className="h-3 w-3" />
                        {t('addLesson')}
                      </Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="divide-y">
                  {mod.lessons.map((lesson, lessonIndex) => (
                    <LessonRow
                      key={lesson.id}
                      courseId={courseId}
                      lesson={lesson}
                      lessonIndex={lessonIndex}
                      totalLessons={mod.lessons.length}
                      isPending={isPending}
                      onMoveUp={() => moveLessonUp(mod.id, lessonIndex)}
                      onMoveDown={() => moveLessonDown(mod.id, lessonIndex)}
                      onMoveToModule={() => openMoveLessonDialog(lesson, mod.id)}
                      tStatus={tStatus}
                      t={t}
                    />
                  ))}
                </div>
              )}
            </CollapsibleContent>
          </Collapsible>
        </Card>
      ))}

      {/* Unassigned Lessons */}
      {unassignedLessons.length > 0 && (
        <Card>
          <div className="px-4 py-3 bg-muted/20 border-b">
            <div className="flex items-center gap-2">
              <IconBook className="h-4 w-4 text-muted-foreground" />
              <span className="font-semibold text-muted-foreground">{t('unassigned')}</span>
              <Badge variant="secondary" className="text-[10px]">
                {t('lessonCount', { count: unassignedLessons.length })}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">{t('unassignedHint')}</p>
          </div>
          <div className="divide-y">
            {unassignedLessons.map((lesson, index) => (
              <LessonRow
                key={lesson.id}
                courseId={courseId}
                lesson={lesson}
                lessonIndex={index}
                totalLessons={unassignedLessons.length}
                isPending={isPending}
                onMoveUp={() => moveLessonUp(null, index)}
                onMoveDown={() => moveLessonDown(null, index)}
                onMoveToModule={() => openMoveLessonDialog(lesson, null)}
                tStatus={tStatus}
                t={t}
              />
            ))}
          </div>
        </Card>
      )}

      {/* Empty state */}
      {modules.length === 0 && unassignedLessons.length === 0 && (
        <Card className="border-dashed border-2">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted mb-4">
              <IconBook size={28} className="text-muted-foreground/40" />
            </div>
            <h3 className="text-xl font-bold mb-1.5">{t('emptyTitle')}</h3>
            <p className="text-sm text-muted-foreground max-w-sm mb-6">{t('emptyDescription')}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="outline" className="gap-2" onClick={() => setBulkImportOpen(true)}>
                <IconUpload className="h-4 w-4" />
                Bulk Upload
              </Button>
              <Button variant="outline" className="gap-2" onClick={openCreateModuleDialog}>
                <IconFolderPlus className="h-4 w-4" />
                {t('addModule')}
              </Button>
              <Link href={`/dashboard/teacher/courses/${courseId}/lessons/new`}>
                <Button className="gap-2">
                  <IconPlus className="h-4 w-4" />
                  {t('addLesson')}
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ---- Module Create/Edit Dialog ---- */}
      <Dialog open={moduleDialogOpen} onOpenChange={setModuleDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingModule ? t('editModuleTitle') : t('createModuleTitle')}</DialogTitle>
            <DialogDescription>
              {editingModule ? t('editModuleDesc') : t('createModuleDesc')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="module-title">{t('moduleTitle')}</Label>
              <Input
                id="module-title"
                value={moduleForm.title}
                onChange={(e) => setModuleForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={t('moduleTitlePlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="module-desc">{t('moduleDescription')}</Label>
              <Textarea
                id="module-desc"
                value={moduleForm.description}
                onChange={(e) => setModuleForm((f) => ({ ...f, description: e.target.value }))}
                placeholder={t('moduleDescPlaceholder')}
                rows={3}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t('moduleStatus')}</Label>
                <Select
                  value={moduleForm.status}
                  onValueChange={(v) => v && setModuleForm((f) => ({ ...f, status: v as ModuleStatus }))}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="draft">{tStatus('draft')}</SelectItem>
                      <SelectItem value="published">{tStatus('published')}</SelectItem>
                      <SelectItem value="archived">{tStatus('archived')}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t('unlockType')}</Label>
                <Select
                  value={moduleForm.unlock_type}
                  onValueChange={(v) => v && setModuleForm((f) => ({ ...f, unlock_type: v as ModuleUnlockType }))}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="immediate">{t('unlock.immediate')}</SelectItem>
                      <SelectItem value="sequential">{t('unlock.sequential')}</SelectItem>
                      <SelectItem value="date">{t('unlock.date')}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {moduleForm.unlock_type === 'date' && (
              <div className="space-y-2">
                <Label htmlFor="module-unlock-at">{t('unlockDate')}</Label>
                <Input
                  id="module-unlock-at"
                  type="datetime-local"
                  value={moduleForm.unlock_at}
                  onChange={(e) => setModuleForm((f) => ({ ...f, unlock_at: e.target.value }))}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModuleDialogOpen(false)}>
              {t('cancel')}
            </Button>
            <Button onClick={handleModuleSubmit} disabled={isPending}>
              {editingModule ? t('saveChanges') : t('createModule')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---- Delete Module Confirmation ---- */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('deleteModuleTitle')}</DialogTitle>
            <DialogDescription>
              {deletingModule && deletingModule.lessons.length > 0
                ? t('deleteModuleWarning', { count: deletingModule.lessons.length })
                : t('deleteModuleConfirm')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" onClick={handleDeleteModule} disabled={isPending}>
              {t('deleteModule')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---- Move Lesson Dialog ---- */}
      <Dialog open={moveLessonDialogOpen} onOpenChange={setMoveLessonDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('moveLessonTitle')}</DialogTitle>
            <DialogDescription>
              {t('moveLessonDesc', { lesson: movingLesson?.lesson.title ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Label>{t('targetModule')}</Label>
            <Select value={moveTargetModuleId} onValueChange={(val) => setMoveTargetModuleId(val ?? '__unassigned__')}>
              <SelectTrigger className="mt-2"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="__unassigned__">{t('unassigned')}</SelectItem>
                  {modules.map((m) => (
                    <SelectItem key={m.id} value={m.id} disabled={m.id === movingLesson?.fromModuleId}>
                      {m.title}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveLessonDialogOpen(false)}>
              {t('cancel')}
            </Button>
            <Button onClick={handleMoveLesson} disabled={isPending}>
              {t('moveLesson')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BulkImportModal
        open={bulkImportOpen}
        onOpenChange={setBulkImportOpen}
        courseId={courseId}
        modules={modules}
        startingSequence={totalLessons + 1}
        onImported={handleBulkImported}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Lesson Row Sub-component                                           */
/* ------------------------------------------------------------------ */

interface LessonRowProps {
  courseId: number
  lesson: ModuleLessonSummary
  lessonIndex: number
  totalLessons: number
  isPending: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onMoveToModule: () => void
  tStatus: ReturnType<typeof useTranslations>
  t: ReturnType<typeof useTranslations>
}

function LessonRow({
  courseId,
  lesson,
  lessonIndex,
  totalLessons,
  isPending,
  onMoveUp,
  onMoveDown,
  onMoveToModule,
  tStatus,
  t,
}: LessonRowProps) {
  return (
    <div className="flex items-center gap-2 px-4 py-2.5 group hover:bg-muted/30 transition-colors">
      {/* Reorder buttons */}
      <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled={isPending || lessonIndex === 0}
          onClick={onMoveUp}
          aria-label={t('moveUp')}
        >
          <IconArrowUp className="h-3 w-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          disabled={isPending || lessonIndex >= totalLessons - 1}
          onClick={onMoveDown}
          aria-label={t('moveDown')}
        >
          <IconArrowDown className="h-3 w-3" />
        </Button>
      </div>

      {/* Sequence number & type icon */}
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-tint text-brand-text font-semibold text-xs">
        {lessonIndex + 1}
      </div>
      <div className="text-muted-foreground shrink-0">
        {getLessonTypeIcon(lesson)}
      </div>

      {/* Lesson info */}
      <Link
        href={`/dashboard/teacher/courses/${courseId}/lessons/${lesson.id}`}
        className="flex-1 min-w-0 hover:text-brand-text transition-colors"
      >
        <span className="font-medium truncate block">{lesson.title}</span>
      </Link>

      {/* Badges */}
      <div className="flex items-center gap-1.5 shrink-0">
        <LessonPreviewToggle
          courseId={courseId}
          lessonId={lesson.id}
          isPreview={Boolean(lesson.is_preview)}
          lessonTitle={lesson.title}
        />
        <ContentStatusBadge status={lesson.status} label={tStatus(lesson.status)} />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-0.5 shrink-0">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={onMoveToModule}
          disabled={isPending}
          aria-label={t('moveToModule')}
        >
          <IconArrowsTransferDown className="h-3.5 w-3.5" />
        </Button>
        <Link href={`/dashboard/teacher/courses/${courseId}/lessons/${lesson.id}`}>
          <Button variant="ghost" size="icon" className="h-7 w-7">
            <IconPencil className="h-3.5 w-3.5" />
          </Button>
        </Link>
        <Link href={`/dashboard/teacher/courses/${courseId}/preview/lessons/${lesson.id}`}>
          <Button variant="ghost" size="icon" className="h-7 w-7">
            <IconEye className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </div>
    </div>
  )
}
