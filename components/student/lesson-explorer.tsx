'use client'

import { withSlug } from '@/lib/slug'
import { useId, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { IconCheck, IconChevronDown, IconChevronRight, IconLock } from '@tabler/icons-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

export interface StudentLesson {
  id: number
  title: string
  description: string | null
  sequence: number
  completed: boolean
  isLocked?: boolean
  lockReason?: string
  module_id?: string | null
}

export interface StudentModuleSection {
  id: string
  title: string
  sequence: number
  status: string
  isLocked?: boolean
  lockReason?: string
  completedLessons?: number
  totalLessons?: number
  lessons: StudentLesson[]
}

/** Search / filter / sort for a student's lesson list — supports multi-module curriculum sections */
export function LessonExplorer({
  lessons,
  modules,
  courseId,
  previewBase,
}: {
  lessons: StudentLesson[]
  modules?: StudentModuleSection[]
  courseId: string
  /** Teacher preview: link here (`<base>/<lessonId>`) and drop the completion filter. */
  previewBase?: string
}) {
  const t = useTranslations('courseDetails')
  const locale = useLocale()
  const id = useId()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | 'pending' | 'completed'>('all')
  const [sort, setSort] = useState<'order' | 'title'>('order')

  // Open modules state: all open by default for rich syllabus overview
  const [openModuleIds, setOpenModuleIds] = useState<Set<string>>(() => {
    return new Set(modules?.map((m) => m.id) || [])
  })

  const toggleModule = (modId: string) => {
    setOpenModuleIds((prev) => {
      const next = new Set(prev)
      if (next.has(modId)) {
        next.delete(modId)
      } else {
        next.add(modId)
      }
      return next
    })
  }

  const statuses = (['all', 'pending', 'completed'] as const).map((value) => ({
    value,
    label: t(`list.${value}`),
  }))
  const sorts = (['order', 'title'] as const).map((value) => ({
    value,
    label: t(`list.${value}`),
  }))

  const query = search.trim().toLocaleLowerCase(locale)
  const visible = lessons
    .filter(
      (l) =>
        (!query || l.title.toLocaleLowerCase(locale).includes(query)) &&
        (status === 'all' || (status === 'completed') === l.completed)
    )
    .sort((a, b) =>
      sort === 'title'
        ? a.title.localeCompare(b.title, locale) || a.id - b.id
        : a.sequence - b.sequence || a.id - b.id
    )

  const filtered = search !== '' || status !== 'all'

  function reset() {
    setSearch('')
    setStatus('all')
  }

  const hasModules = Boolean(modules && modules.length > 0)
  const unassignedLessons = hasModules
    ? lessons.filter((l) => !l.module_id || !modules!.some((m) => m.id === l.module_id))
    : []

  return (
    <div className="flex flex-col gap-4">
      {lessons.length > 0 && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1.5">
              <Label htmlFor={`${id}-search`}>{t('list.search')}</Label>
              <Input
                id={`${id}-search`}
                type="search"
                placeholder={t('list.searchPlaceholder')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {!previewBase && (
              <div className="flex flex-1 basis-36 flex-col gap-1.5 sm:flex-none">
                <Label htmlFor={`${id}-status`}>{t('list.status')}</Label>
                <Select
                  items={statuses}
                  value={status}
                  onValueChange={(v) => setStatus((v as 'all' | 'pending' | 'completed') ?? 'all')}
                >
                  <SelectTrigger id={`${id}-status`} className="w-full sm:w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {statuses.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex flex-1 basis-36 flex-col gap-1.5 sm:flex-none">
              <Label htmlFor={`${id}-sort`}>{t('list.sort')}</Label>
              <Select
                items={sorts}
                value={sort}
                onValueChange={(v) => {
                  if (v === 'order' || v === 'title') setSort(v)
                }}
              >
                <SelectTrigger id={`${id}-sort`} className="w-full sm:w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {sorts.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            {filtered && (
              <Button variant="ghost" size="sm" onClick={reset}>
                {t('list.reset')}
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {t('list.results', { count: visible.length, total: lessons.length })}
          </p>
        </>
      )}

      {lessons.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          {t('noLessons')}
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-10 text-center">
          <p className="font-medium">{t('list.noMatches')}</p>
          <p className="text-sm text-muted-foreground">{t('list.noMatchesHint')}</p>
          <Button variant="outline" size="sm" onClick={reset}>
            {t('list.reset')}
          </Button>
        </div>
      ) : hasModules && !filtered ? (
        /* Multi-Module Hierarchical Curriculum Accordions */
        <div className="space-y-4">
          {modules!.map((mod) => {
            const isOpen = openModuleIds.has(mod.id)
            const modLessons = mod.lessons
            const modTotal = mod.lessons.length
            const modCompleted = mod.lessons.filter((l) => l.completed).length
            const isCompleted = modTotal > 0 && modCompleted === modTotal

            return (
              <div key={mod.id} className="rounded-xl border bg-card/60 overflow-hidden shadow-sm">
                {/* Module Section Header */}
                <button
                  type="button"
                  onClick={() => toggleModule(mod.id)}
                  className="w-full flex items-center justify-between gap-4 p-4 text-left hover:bg-muted/40 transition-colors"
                  aria-expanded={isOpen}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-semibold text-muted-foreground">
                      {mod.sequence}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-sm sm:text-base text-foreground leading-snug truncate">
                        {mod.title}
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {modCompleted} of {modTotal} completed
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {mod.isLocked ? (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground bg-muted px-2 py-1 rounded-md" title={mod.lockReason}>
                        <IconLock className="size-3.5" />
                        <span className="hidden sm:inline">Locked</span>
                      </span>
                    ) : isCompleted ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-success bg-success/15 px-2.5 py-1 rounded-md">
                        <IconCheck className="size-3.5 stroke-[2.5]" />
                        <span className="hidden sm:inline">Completed</span>
                      </span>
                    ) : null}

                    {isOpen ? (
                      <IconChevronDown className="size-4 text-muted-foreground" />
                    ) : (
                      <IconChevronRight className="size-4 text-muted-foreground" />
                    )}
                  </div>
                </button>

                {/* Module Lessons Container */}
                {isOpen && (
                  <div className="border-t bg-background/50 p-3 sm:p-4">
                    {modLessons.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic py-2 text-center">No lessons in this module</p>
                    ) : (
                      <ul className="grid grid-cols-1 gap-2">
                        {modLessons.map((lesson) => renderLessonRow(lesson))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )
          })}

          {/* Unassigned Lessons Section */}
          {unassignedLessons.length > 0 && (
            <div className="rounded-xl border bg-card/60 overflow-hidden shadow-sm">
              <button
                type="button"
                onClick={() => toggleModule('unassigned')}
                className="w-full flex items-center justify-between gap-4 p-4 text-left hover:bg-muted/40 transition-colors"
                aria-expanded={openModuleIds.has('unassigned')}
              >
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-sm sm:text-base text-foreground leading-snug">
                    General Lessons
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {unassignedLessons.filter((l) => l.completed).length} of {unassignedLessons.length} completed
                  </p>
                </div>
                {openModuleIds.has('unassigned') ? (
                  <IconChevronDown className="size-4 text-muted-foreground" />
                ) : (
                  <IconChevronRight className="size-4 text-muted-foreground" />
                )}
              </button>

              {openModuleIds.has('unassigned') && (
                <div className="border-t bg-background/50 p-3 sm:p-4">
                  <ul className="grid grid-cols-1 gap-2">
                    {unassignedLessons.map((lesson) => renderLessonRow(lesson))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Flat List (Filtered or Legacy Mode) */
        <ul className="grid grid-cols-1 gap-2">
          {visible.map((lesson) => renderLessonRow(lesson))}
        </ul>
      )}
    </div>
  )

  function renderLessonRow(lesson: StudentLesson) {
    const isLocked = Boolean(lesson.isLocked)

    if (isLocked) {
      return (
        <li key={lesson.id}>
          <div
            className="flex items-center gap-3 rounded-xl border border-dashed bg-card/50 p-3 text-muted-foreground/70 sm:p-4 cursor-not-allowed opacity-60"
            title={lesson.lockReason || 'Locked'}
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
              <IconLock className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-sm font-medium">{lesson.title}</span>
              {lesson.lockReason && (
                <span className="mt-0.5 block truncate text-xs text-muted-foreground/80">
                  {lesson.lockReason}
                </span>
              )}
            </span>
          </div>
        </li>
      )
    }

    return (
      <li key={lesson.id}>
        <Link
          href={
            previewBase
              ? `${previewBase}/${lesson.id}`
              : `/dashboard/student/courses/${courseId}/lessons/${withSlug(lesson.id, lesson.title)}`
          }
          className="group flex items-center gap-3 rounded-xl border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:p-4"
        >
          <span
            className={cn(
              'flex size-9 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold tabular-nums',
              lesson.completed
                ? 'border-success/20 bg-success/15 text-success'
                : 'bg-background text-muted-foreground group-hover:text-brand-text'
            )}
          >
            {lesson.completed ? <IconCheck className="size-4" aria-hidden="true" /> : lesson.sequence}
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm font-medium group-hover:text-brand-text">
              {lesson.title}
            </span>
            {lesson.description && (
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {lesson.description}
              </span>
            )}
          </span>
          {lesson.completed && (
            <>
              <span className="sr-only">{t('completedLabel')}</span>
              <span aria-hidden="true" className="hidden text-xs font-medium text-success sm:inline">
                {t('completedLabel')}
              </span>
            </>
          )}
          <IconChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>
      </li>
    )
  }
}
