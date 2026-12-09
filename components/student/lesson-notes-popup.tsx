'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { toast } from 'sonner'
import {
  IconCheck,
  IconCopy,
  IconLoader2,
  IconMaximize,
  IconMinimize,
  IconNotebook,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useAristotleOptional } from '@/components/aristotle/aristotle-provider'
import { saveLessonNote, type CourseStudyNoteItem } from '@/app/actions/student/lesson-notes'

interface LessonNotesContextValue {
  courseId: number
  lessonId: number
  lessonTitle: string
  lessonSequence: number
  isOpen: boolean
  open: () => void
  close: () => void
  toggle: () => void
  content: string
  setContent: (value: string) => void
  courseNotes: CourseStudyNoteItem[]
  saveStatus: 'idle' | 'saving' | 'saved' | 'error'
  lastSavedAt: string | null
  saveNow: (overrideContent?: string) => Promise<void>
  clearCurrentNote: () => Promise<void>
  hasCurrentNote: boolean
}

const LessonNotesContext = createContext<LessonNotesContextValue | null>(null)

export function LessonNotesProvider({
  courseId,
  lessonId,
  lessonTitle,
  lessonSequence,
  initialNotes,
  children,
}: {
  courseId: number
  lessonId: number
  lessonTitle: string
  lessonSequence: number
  initialNotes: CourseStudyNoteItem[]
  children: ReactNode
}) {
  const initialCurrent = useMemo(
    () => initialNotes.find((n) => n.lessonId === lessonId),
    [initialNotes, lessonId]
  )

  const [prevLessonId, setPrevLessonId] = useState(lessonId)
  const [isOpen, setIsOpen] = useState(false)
  const [courseNotes, setCourseNotes] = useState<CourseStudyNoteItem[]>(initialNotes)
  const [content, setContentState] = useState<string>(initialCurrent?.content ?? '')
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    initialCurrent?.content ? 'saved' : 'idle'
  )
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initialCurrent?.updatedAt ?? null)

  const latestContentRef = useRef(content)
  const savedContentRef = useRef(initialCurrent?.content ?? '')
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Reset editor state when navigating between lessons inside the course.
  if (prevLessonId !== lessonId) {
    setPrevLessonId(lessonId)
    const match = courseNotes.find((n) => n.lessonId === lessonId)
    const nextText = match?.content ?? ''
    setContentState(nextText)
    setSaveStatus(nextText ? 'saved' : 'idle')
    setLastSavedAt(match?.updatedAt ?? null)
  }

  useEffect(() => {
    const match = courseNotes.find((n) => n.lessonId === lessonId)
    const nextText = match?.content ?? ''
    latestContentRef.current = nextText
    savedContentRef.current = nextText
  }, [lessonId]) // eslint-disable-line react-hooks/exhaustive-deps

  const persistNote = useCallback(
    async (textToSave: string) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      if (textToSave === savedContentRef.current) return

      setSaveStatus('saving')
      const result = await saveLessonNote({
        courseId,
        lessonId,
        content: textToSave,
      })

      if (!result.ok) {
        setSaveStatus('error')
        toast.error(result.error)
        return
      }

      savedContentRef.current = textToSave
      setLastSavedAt(result.updatedAt)
      setSaveStatus(result.deleted ? 'idle' : 'saved')

      setCourseNotes((prev) => {
        const filtered = prev.filter((n) => n.lessonId !== lessonId)
        if (result.deleted) return filtered
        return [
          {
            id: result.noteId || `${lessonId}`,
            lessonId,
            lessonTitle,
            lessonSequence,
            content: textToSave,
            updatedAt: result.updatedAt,
          },
          ...filtered,
        ]
      })
    },
    [courseId, lessonId, lessonSequence, lessonTitle]
  )

  const setContent = useCallback(
    (nextValue: string) => {
      latestContentRef.current = nextValue
      setContentState(nextValue)
      setSaveStatus('idle')

      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = setTimeout(() => {
        void persistNote(latestContentRef.current)
      }, 700)
    },
    [persistNote]
  )

  const saveNow = useCallback(
    async (overrideContent?: string) => {
      await persistNote(overrideContent ?? latestContentRef.current)
    },
    [persistNote]
  )

  const clearCurrentNote = useCallback(async () => {
    latestContentRef.current = ''
    setContentState('')
    await persistNote('')
    toast.success('Lesson note cleared')
  }, [persistNote])

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [])

  // Keyboard shortcut: Alt+N toggles the floating notes popup while studying.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setIsOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const open = useCallback(() => setIsOpen(true), [])
  const close = useCallback(() => {
    if (latestContentRef.current !== savedContentRef.current) {
      void persistNote(latestContentRef.current)
    }
    setIsOpen(false)
  }, [persistNote])
  const toggle = useCallback(() => {
    setIsOpen((prev) => {
      if (prev && latestContentRef.current !== savedContentRef.current) {
        void persistNote(latestContentRef.current)
      }
      return !prev
    })
  }, [persistNote])

  const value: LessonNotesContextValue = {
    courseId,
    lessonId,
    lessonTitle,
    lessonSequence,
    isOpen,
    open,
    close,
    toggle,
    content,
    setContent,
    courseNotes,
    saveStatus,
    lastSavedAt,
    saveNow,
    clearCurrentNote,
    hasCurrentNote: content.trim().length > 0,
  }

  return (
    <LessonNotesContext.Provider value={value}>
      {children}
      <LessonNotesFloatingWidget />
    </LessonNotesContext.Provider>
  )
}

export function LessonNotesHeaderTrigger() {
  const ctx = useContext(LessonNotesContext)
  if (!ctx) return null

  return (
    <Button
      type="button"
      variant={ctx.isOpen ? 'secondary' : 'outline'}
      size="sm"
      onClick={ctx.toggle}
      data-testid="lesson-notes-header-trigger"
      className="gap-1.5 shrink-0"
      title="Open Study Notes (Alt+N)"
    >
      <IconNotebook className="h-4 w-4" />
      <span className="hidden sm:inline">Notes</span>
      {ctx.hasCurrentNote && (
        <span
          className="h-1.5 w-1.5 rounded-full bg-primary"
          aria-label="This lesson has saved notes"
        />
      )}
    </Button>
  )
}

function LessonNotesFloatingWidget() {
  const ctx = useContext(LessonNotesContext)
  const aristotle = useAristotleOptional()
  const locale = useLocale()
  const [activeTab, setActiveTab] = useState<'lesson' | 'all'>('lesson')
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (ctx?.isOpen && activeTab === 'lesson') {
      const id = requestAnimationFrame(() => {
        textareaRef.current?.focus()
      })
      return () => cancelAnimationFrame(id)
    }
  }, [ctx?.isOpen, activeTab])

  useEffect(() => {
    if (!ctx?.isOpen) return
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') ctx.close()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [ctx])

  if (!ctx) return null

  const aristotleVisible = Boolean(aristotle?.isEnabled)
  const bottomOffsetClass = aristotleVisible ? 'bottom-22' : 'bottom-6'

  const handleCopy = async () => {
    if (!ctx.content.trim()) return
    try {
      await navigator.clipboard.writeText(ctx.content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Could not copy notes')
    }
  }

  return (
    <>
      {/* Floating quick trigger button (stays visible while scrolling the lesson) */}
      {!ctx.isOpen && (
        <Button
          type="button"
          onClick={ctx.open}
          data-testid="lesson-notes-floating-trigger"
          className={cn(
            'fixed right-6 z-40 h-11 gap-2 rounded-full px-4 shadow-lg transition-all hover:shadow-xl active:scale-95',
            bottomOffsetClass
          )}
          aria-label="Take study notes"
          title="Take study notes (Alt+N)"
        >
          <IconNotebook className="h-4 w-4" />
          <span className="text-sm font-semibold">Notes</span>
          {ctx.hasCurrentNote && (
            <span className="ml-0.5 rounded-full bg-primary-foreground/20 px-1.5 py-0.5 text-[10px] font-bold">
              1
            </span>
          )}
        </Button>
      )}

      {/* Non-blocking floating popup notepad so the student can read/watch while typing */}
      {ctx.isOpen && (
        <aside
          role="dialog"
          aria-label="Study Notes"
          aria-modal="false"
          data-testid="lesson-notes-popup"
          className={cn(
            'fixed right-4 sm:right-6 z-50 flex flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl transition-all',
            aristotleVisible ? 'bottom-22' : 'bottom-6',
            expanded
              ? 'w-[min(560px,calc(100vw-2rem))] h-[min(560px,calc(100dvh-7rem))]'
              : 'w-[min(390px,calc(100vw-2rem))] h-[min(430px,calc(100dvh-7rem))]'
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-3">
            <div className="min-w-0 flex items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <IconNotebook className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight">Study Notes</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  Lesson {ctx.lessonSequence}: {ctx.lessonTitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <span
                data-testid="lesson-notes-status"
                className="mr-1 text-[11px] text-muted-foreground flex items-center gap-1"
              >
                {ctx.saveStatus === 'saving' && (
                  <>
                    <IconLoader2 className="h-3 w-3 animate-spin" />
                    Saving
                  </>
                )}
                {ctx.saveStatus === 'saved' && (
                  <>
                    <IconCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    Saved
                  </>
                )}
                {ctx.saveStatus === 'error' && (
                  <span className="text-destructive">Error</span>
                )}
              </span>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? 'Compact notes popup' : 'Expand notes popup'}
              >
                {expanded ? (
                  <IconMinimize className="h-3.5 w-3.5" />
                ) : (
                  <IconMaximize className="h-3.5 w-3.5" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={ctx.close}
                data-testid="lesson-notes-close"
                aria-label="Close notes popup"
              >
                <IconX className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 border-b px-3 py-1.5 bg-background">
            <button
              type="button"
              onClick={() => setActiveTab('lesson')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                activeTab === 'lesson'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              This Lesson
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              data-testid="lesson-notes-all-tab"
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                activeTab === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              Course Notes ({ctx.courseNotes.length})
            </button>
          </div>

          {/* Body */}
          {activeTab === 'lesson' ? (
            <div className="flex flex-1 flex-col min-h-0 p-3 gap-2.5">
              <Textarea
                ref={textareaRef}
                value={ctx.content}
                onChange={(e) => ctx.setContent(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault()
                    void ctx.saveNow()
                  }
                }}
                data-testid="lesson-notes-textarea"
                placeholder="Write key takeaways, questions, or timestamps while you learn... (auto-saves)"
                className="flex-1 resize-none text-sm leading-relaxed"
              />

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-muted-foreground"
                    disabled={!ctx.hasCurrentNote}
                    onClick={handleCopy}
                  >
                    {copied ? (
                      <>
                        <IconCheck className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <IconCopy className="mr-1 h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                    disabled={!ctx.hasCurrentNote}
                    onClick={() => void ctx.clearCurrentNote()}
                    data-testid="lesson-notes-clear"
                  >
                    <IconTrash className="mr-1 h-3.5 w-3.5" />
                    Clear
                  </Button>
                </div>

                <Button
                  type="button"
                  size="sm"
                  className="h-7 px-3 text-xs"
                  onClick={() => void ctx.saveNow()}
                  disabled={ctx.saveStatus === 'saving'}
                  data-testid="lesson-notes-save"
                >
                  Save note
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {ctx.courseNotes.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center px-4">
                  <IconNotebook className="h-8 w-8 text-muted-foreground/50 mb-2" />
                  <p className="text-sm font-medium">No notes in this course yet</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Switch to &ldquo;This Lesson&rdquo; to start taking notes while you study.
                  </p>
                </div>
              ) : (
                ctx.courseNotes.map((note) => {
                  const isCurrent = note.lessonId === ctx.lessonId
                  return (
                    <Link
                      key={note.id}
                      href={`/${locale}/dashboard/student/courses/${ctx.courseId}/lessons/${note.lessonId}`}
                      onClick={() => {
                        if (isCurrent) setActiveTab('lesson')
                      }}
                      className={cn(
                        'block rounded-xl border p-3 transition-colors hover:bg-muted/50',
                        isCurrent ? 'border-primary/40 bg-primary/5' : 'border-border'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-semibold truncate">
                          Lesson {note.lessonSequence}: {note.lessonTitle}
                        </span>
                        {isCurrent && (
                          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                            Current
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">
                        {note.content}
                      </p>
                    </Link>
                  )
                })
              )}
            </div>
          )}
        </aside>
      )}
    </>
  )
}
