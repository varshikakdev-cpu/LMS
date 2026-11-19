'use client'

import { withSlug } from '@/lib/slug'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import {
  IconCheck,
  IconPlayerPlay,
  IconArrowLeft,
  IconLock,
  IconMessages,
  IconChevronDown,
  IconChevronRight,
  IconBookmark,
  IconBookmarkFilled,
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

export interface SidebarLesson {
  id: number
  title: string
  sequence: number
  isCompleted: boolean
  isLocked?: boolean
  lockReason?: string
  module_id?: string | null
}

export interface SidebarModule {
  id: string
  title: string
  sequence: number
  status: string
  isLocked?: boolean
  lockReason?: string
  completedLessons?: number
  totalLessons?: number
  lessons: SidebarLesson[]
}

export interface LessonSidebarProps {
  courseId: number
  courseTitle: string
  lessons: SidebarLesson[]
  modules?: SidebarModule[]
  currentLessonId?: number
  requireSequentialCompletion?: boolean
  /** The course feed (#868); omitted when the school has no community. */
  communityHref?: string
}

export function LessonSidebar({
  courseId,
  courseTitle,
  lessons,
  modules,
  currentLessonId,
  requireSequentialCompletion = false,
  communityHref,
}: LessonSidebarProps) {
  const t = useTranslations('components.lessonSidebar')
  const tc = useTranslations('community')

  // Total course completion
  const completedCount = lessons.filter((l) => l.isCompleted).length
  const progress = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0

  // Collapsible modules state: auto-expand the module holding the active lesson
  const [expandedModules, setExpandedModules] = useState<Set<string>>(() => {
    const initial = new Set<string>()
    if (modules && modules.length > 0) {
      if (currentLessonId) {
        const activeMod = modules.find((m) => m.lessons.some((l) => l.id === currentLessonId))
        if (activeMod) {
          initial.add(activeMod.id)
        } else {
          initial.add(modules[0].id)
        }
      } else {
        initial.add(modules[0].id)
      }
    }
    return initial
  })

  // Bookmark support via localStorage (lazily initialized)
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<number>>(() => {
    if (typeof window === 'undefined') return new Set()
    try {
      const stored = localStorage.getItem(`makt_bookmarks_${courseId}`)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed)) {
          return new Set(parsed)
        }
      }
    } catch {
      // LocalStorage disabled or unavailable
    }
    return new Set()
  })
  const [filterBookmarksOnly, setFilterBookmarksOnly] = useState(false)

  const toggleBookmark = (e: React.MouseEvent, lessonId: number) => {
    e.preventDefault()
    e.stopPropagation()
    setBookmarkedIds((prev) => {
      const next = new Set(prev)
      if (next.has(lessonId)) {
        next.delete(lessonId)
      } else {
        next.add(lessonId)
      }
      try {
        localStorage.setItem(`makt_bookmarks_${courseId}`, JSON.stringify(Array.from(next)))
      } catch {
        // Ignore storage write errors
      }
      return next
    })
  }

  const toggleModule = (moduleId: string) => {
    setExpandedModules((prev) => {
      const next = new Set(prev)
      if (next.has(moduleId)) {
        next.delete(moduleId)
      } else {
        next.add(moduleId)
      }
      return next
    })
  }

  // Filter lessons if bookmark filter is enabled
  const isLessonVisible = (lesson: SidebarLesson) => {
    if (filterBookmarksOnly && !bookmarkedIds.has(lesson.id)) {
      return false
    }
    return true
  }

  const hasModules = Boolean(modules && modules.length > 0)

  // Identify any unassigned lessons when modules are provided
  const unassignedLessons = hasModules
    ? lessons.filter((l) => !l.module_id || !modules!.some((m) => m.id === l.module_id))
    : []

  return (
    <aside className="h-full w-80 shrink-0 border-l bg-card/50 overflow-y-auto flex flex-col">
      {/* Course header */}
      <div className="sticky top-0 bg-card/80 backdrop-blur-sm border-b p-4 z-10">
        <Link
          href={`/dashboard/student/courses/${courseId}`}
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors mb-3"
        >
          <IconArrowLeft className="h-3 w-3" />
          {t('backToCourse')}
        </Link>
        <h2 className="font-semibold text-sm leading-snug line-clamp-2">{courseTitle}</h2>

        {/* Progress bar */}
        <div className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span className="font-medium">
              {completedCount}/{lessons.length}
            </span>
            <span className="font-bold tabular-nums">{progress}%</span>
          </div>
          <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-success rounded-full transition-all duration-500 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Bookmark filter toggle & Community link */}
        <div className="mt-3 flex items-center justify-between gap-2 pt-1 border-t border-border/40">
          <button
            type="button"
            onClick={() => setFilterBookmarksOnly((v) => !v)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
              filterBookmarksOnly
                ? 'bg-brand-tint text-brand-text'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
            )}
            title={t('filterBookmarks')}
          >
            {filterBookmarksOnly ? (
              <IconBookmarkFilled className="h-3.5 w-3.5 text-primary" />
            ) : (
              <IconBookmark className="h-3.5 w-3.5" />
            )}
            <span>{filterBookmarksOnly ? t('bookmarks') : t('all')}</span>
          </button>

          {communityHref && (
            <Link
              href={communityHref}
              data-testid="lesson-sidebar-community-link"
              className="inline-flex min-h-6 items-center gap-1.5 rounded px-1 text-xs text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <IconMessages aria-hidden="true" className="h-3.5 w-3.5" />
              {tc('courseEntry.title')}
            </Link>
          )}
        </div>
      </div>

      {/* Navigation Curriculum List */}
      <nav className="flex-1 p-2" aria-label={t('lessonList')}>
        {hasModules ? (
          /* Multi-Module Hierarchical Navigation */
          <div className="space-y-2">
            {modules!.map((mod) => {
              const isExpanded = expandedModules.has(mod.id)
              const modLessons = mod.lessons.filter(isLessonVisible)
              const modTotal = mod.lessons.length
              const modCompleted = mod.lessons.filter((l) => l.isCompleted).length
              const isModCompleted = modTotal > 0 && modCompleted === modTotal

              return (
                <div key={mod.id} className="rounded-lg border border-border/50 bg-background/50 overflow-hidden">
                  {/* Module Accordion Header */}
                  <button
                    type="button"
                    onClick={() => toggleModule(mod.id)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold hover:bg-muted/60 transition-colors"
                    aria-expanded={isExpanded}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {isExpanded ? (
                        <IconChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      ) : (
                        <IconChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate">{mod.title}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {mod.isLocked ? (
                        <span title={mod.lockReason || t('moduleLocked')}>
                          <IconLock className="h-3.5 w-3.5 text-muted-foreground/60" />
                        </span>
                      ) : isModCompleted ? (
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-success/20 text-success">
                          <IconCheck className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      ) : (
                        <span className="text-[10px] tabular-nums font-normal text-muted-foreground">
                          {modCompleted}/{modTotal}
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Module Lessons */}
                  {isExpanded && (
                    <ul className="px-1.5 pb-2 pt-0.5 space-y-0.5 border-t border-border/30">
                      {modLessons.length === 0 ? (
                        <li className="px-3 py-2 text-[11px] text-muted-foreground italic">
                          {filterBookmarksOnly ? 'No bookmarks in this module' : 'No lessons in this module'}
                        </li>
                      ) : (
                        modLessons.map((lesson) => renderLessonItem(lesson))
                      )}
                    </ul>
                  )}
                </div>
              )
            })}

            {/* Unassigned Lessons Container (if any exist) */}
            {unassignedLessons.length > 0 && (
              <div className="rounded-lg border border-border/50 bg-background/50 overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleModule('unassigned')}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold hover:bg-muted/60 transition-colors"
                  aria-expanded={expandedModules.has('unassigned')}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {expandedModules.has('unassigned') ? (
                      <IconChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <IconChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{t('generalLessons')}</span>
                  </div>
                  <span className="text-[10px] tabular-nums font-normal text-muted-foreground">
                    {unassignedLessons.filter((l) => l.isCompleted).length}/{unassignedLessons.length}
                  </span>
                </button>

                {expandedModules.has('unassigned') && (
                  <ul className="px-1.5 pb-2 pt-0.5 space-y-0.5 border-t border-border/30">
                    {unassignedLessons.filter(isLessonVisible).map((lesson) => renderLessonItem(lesson))}
                  </ul>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Legacy Flat Navigation Fallback */
          <ul className="space-y-0.5">
            {lessons.filter(isLessonVisible).map((lesson, index) => {
              const isLocked =
                lesson.isLocked ??
                (requireSequentialCompletion &&
                  !lesson.isCompleted &&
                  index > 0 &&
                  lessons.slice(0, index).some((l) => !l.isCompleted))

              return renderLessonItem({ ...lesson, isLocked })
            })}
          </ul>
        )}
      </nav>
    </aside>
  )

  function renderLessonItem(lesson: SidebarLesson) {
    const isActive = lesson.id === currentLessonId
    const isLocked = Boolean(lesson.isLocked)
    const isBookmarked = bookmarkedIds.has(lesson.id)

    const content = (
      <>
        {/* Status indicator */}
        <span
          className={cn(
            'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold mt-0.5 transition-all',
            isLocked
              ? 'bg-muted text-muted-foreground/50'
              : lesson.isCompleted
                ? 'bg-success text-success-foreground'
                : isActive
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground'
          )}
        >
          {isLocked ? (
            <IconLock className="h-3 w-3" />
          ) : lesson.isCompleted ? (
            <IconCheck className="h-3.5 w-3.5" />
          ) : isActive ? (
            <IconPlayerPlay className="h-3 w-3" />
          ) : (
            <span>{lesson.sequence}</span>
          )}
        </span>

        {/* Title */}
        <div className="flex-1 min-w-0 pr-1">
          <span
            className={cn(
              'line-clamp-2 leading-snug text-[13px]',
              isActive ? 'font-semibold' : 'font-medium',
              lesson.isCompleted && !isActive && 'opacity-70',
              isLocked && 'opacity-50'
            )}
          >
            {lesson.title}
          </span>
        </div>

        {/* Bookmark toggle button */}
        <button
          type="button"
          onClick={(e) => toggleBookmark(e, lesson.id)}
          className={cn(
            'opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity p-1 rounded hover:bg-muted-foreground/10 shrink-0',
            isBookmarked && 'opacity-100 text-primary'
          )}
          title={isBookmarked ? 'Remove bookmark' : 'Bookmark lesson'}
          aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark lesson'}
        >
          {isBookmarked ? (
            <IconBookmarkFilled className="h-3.5 w-3.5 text-primary" />
          ) : (
            <IconBookmark className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
          )}
        </button>
      </>
    )

    return (
      <li key={lesson.id}>
        {isLocked ? (
          <div
            className="flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground cursor-not-allowed opacity-60"
            title={lesson.lockReason || t('locked')}
          >
            {content}
          </div>
        ) : (
          <Link
            href={`/dashboard/student/courses/${courseId}/lessons/${withSlug(lesson.id, lesson.title)}`}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              'flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-all group',
              isActive
                ? 'bg-brand-tint text-brand-text font-medium'
                : 'hover:bg-muted text-muted-foreground hover:text-foreground'
            )}
          >
            {content}
          </Link>
        )}
      </li>
    )
  }
}
