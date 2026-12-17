'use client'

import { useEffect, useState, useTransition } from 'react'
import { toast } from 'sonner'
import {
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconPlayerPlay,
  IconPlayerStop,
  IconPresentation,
  IconSparkles,
  IconVideo,
} from '@tabler/icons-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  generatePresentationDeckAction,
  listCourseDraftLessonsAction,
  savePresentationToLessonAction,
} from '@/app/actions/teacher/ai-presentation'
import {
  formatPresentationDeckAsMarkdown,
  type PresentationDeck,
} from '@/lib/ai/presentation-deck'
import { getVoiceLangTag, isSpeechSynthesisSupported } from '@/lib/ai/voice-speech'

export function PresentationStudioPanel({
  courseId,
  defaultLanguage = 'en',
  onSaved,
}: {
  courseId: number | null
  defaultLanguage?: 'en' | 'es' | 'ta'
  onSaved?: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [topic, setTopic] = useState('')
  const [audience, setAudience] = useState('Beginners & Students')
  const [language, setLanguage] = useState<'en' | 'es' | 'ta'>(defaultLanguage)
  const [slideCount, setSlideCount] = useState(6)
  const [sourceText, setSourceText] = useState('')

  const [deck, setDeck] = useState<PresentationDeck | null>(null)
  const [aiGenerated, setAiGenerated] = useState(false)
  const [fallbackReason, setFallbackReason] = useState<string | null>(null)
  const [activeSlideIndex, setActiveSlideIndex] = useState(0)
  const [isSpeaking, setIsSpeaking] = useState(false)

  const [lessons, setLessons] = useState<Array<{ id: number; title: string; status: string | null }>>([])
  const [selectedLessonId, setSelectedLessonId] = useState<number | ''>('')

  useEffect(() => {
    if (!courseId) {
      setLessons([])
      setSelectedLessonId('')
      return
    }
    let active = true
    void listCourseDraftLessonsAction(courseId).then((res) => {
      if (!active || !res.ok || !res.lessons) return
      setLessons(res.lessons)
      if (res.lessons.length > 0) {
        setSelectedLessonId(res.lessons[0].id)
      }
    })
    return () => {
      active = false
    }
  }, [courseId])

  useEffect(() => {
    return () => {
      if (isSpeechSynthesisSupported()) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  const stopNarration = () => {
    if (isSpeechSynthesisSupported()) {
      window.speechSynthesis.cancel()
    }
    setIsSpeaking(false)
  }

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault()
    stopNarration()
    startTransition(async () => {
      const res = await generatePresentationDeckAction({
        topic,
        audience,
        language,
        slideCount,
        sourceText: sourceText || undefined,
      })
      if (!res.ok || !res.deck) {
        toast.error(res.error || 'Could not generate presentation deck')
        return
      }
      setDeck(res.deck)
      setAiGenerated(Boolean(res.aiGenerated))
      setFallbackReason(res.fallbackReason ?? null)
      setActiveSlideIndex(0)
      toast.success(`Generated ${res.deck.slides.length}-slide deck & narrator script`)
    })
  }

  const currentSlide = deck?.slides[activeSlideIndex] ?? null

  const toggleNarrateSlide = () => {
    if (!currentSlide || !deck) return
    if (!isSpeechSynthesisSupported()) {
      toast.info('Browser speech preview is not available in this browser.')
      return
    }
    if (isSpeaking) {
      stopNarration()
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(currentSlide.narrationScript)
    utterance.lang = getVoiceLangTag(deck.language)
    utterance.onend = () => setIsSpeaking(false)
    utterance.onerror = () => setIsSpeaking(false)
    setIsSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }

  const handleDownloadMarkdown = () => {
    if (!deck) return
    const md = formatPresentationDeckAsMarkdown(deck)
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${deck.deckTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'presentation'}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleSaveToLesson = () => {
    if (!deck || !courseId || !selectedLessonId) return
    startTransition(async () => {
      const res = await savePresentationToLessonAction({
        courseId,
        lessonId: Number(selectedLessonId),
        deck,
      })
      if (!res.ok) {
        toast.error(res.error || 'Failed to save to lesson')
        return
      }
      toast.success('Approved slides & video script saved to lesson draft.')
      onSaved?.()
    })
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <IconPresentation className="size-4 text-primary" />
            AI Slide Deck &amp; Video Script Studio
          </CardTitle>
          <CardDescription>
            Generate structured presentation slides, visual cues, and a synchronized narrator video script. Nothing is saved or published without your approval.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleGenerate} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="m18-topic">Lesson or Video Topic</Label>
              <Input
                id="m18-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., Introduction to Neural Networks"
                required
                minLength={3}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="m18-audience">Target Audience</Label>
              <Input
                id="m18-audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="m18-language">Language</Label>
                <select
                  id="m18-language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as 'en' | 'es' | 'ta')}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                >
                  <option value="en">English</option>
                  <option value="ta">Tamil</option>
                  <option value="es">Spanish</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="m18-slides">Slides</Label>
                <Input
                  id="m18-slides"
                  type="number"
                  min={4}
                  max={10}
                  value={slideCount}
                  onChange={(e) => setSlideCount(Math.min(10, Math.max(4, Number(e.target.value) || 6)))}
                />
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="m18-source">Optional Key Notes / Reference Text</Label>
              <Textarea
                id="m18-source"
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="Paste key points or syllabus notes to ground the slides..."
                rows={3}
              />
            </div>

            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" disabled={isPending || topic.trim().length < 3} className="gap-1.5">
                <IconSparkles className="size-4" />
                {isPending ? 'Generating...' : 'Generate Deck & Video Script'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {deck && currentSlide && (
        <Card data-testid="m18-presentation-preview">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">{deck.deckTitle}</CardTitle>
                <CardDescription>
                  {deck.slides.length} slides · ~{deck.totalMinutes} min narrated script
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={aiGenerated ? 'default' : 'secondary'}>
                  {aiGenerated ? 'AI Generated' : 'Template Fallback'}
                </Badge>
                <Button type="button" variant="outline" size="sm" onClick={handleDownloadMarkdown} className="gap-1.5">
                  <IconDownload className="size-3.5" />
                  Export .md
                </Button>
              </div>
            </div>
            {fallbackReason && (
              <p className="text-xs text-muted-foreground mt-1">{fallbackReason}</p>
            )}
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Slide Preview Card */}
            <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Slide {currentSlide.slideNumber} of {deck.slides.length} · ~{currentSlide.durationSeconds}s
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={activeSlideIndex === 0}
                    onClick={() => {
                      stopNarration()
                      setActiveSlideIndex((i) => Math.max(0, i - 1))
                    }}
                    aria-label="Previous slide"
                  >
                    <IconChevronLeft className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    disabled={activeSlideIndex >= deck.slides.length - 1}
                    onClick={() => {
                      stopNarration()
                      setActiveSlideIndex((i) => Math.min(deck.slides.length - 1, i + 1))
                    }}
                    aria-label="Next slide"
                  >
                    <IconChevronRight className="size-4" />
                  </Button>
                </div>
              </div>

              <h4 className="text-lg font-semibold">{currentSlide.title}</h4>
              <ul className="list-disc pl-5 space-y-1 text-sm">
                {currentSlide.bulletPoints.map((bp, idx) => (
                  <li key={idx}>{bp}</li>
                ))}
              </ul>

              <div className="rounded-md border bg-background p-2.5 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Visual / Diagram Cue: </span>
                {currentSlide.visualCue}
              </div>

              <div className="rounded-md border bg-background p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    <IconVideo className="size-3.5 text-primary" />
                    Narrator Video Script
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={toggleNarrateSlide}
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    {isSpeaking ? (
                      <>
                        <IconPlayerStop className="size-3.5" />
                        Stop Rehearsal
                      </>
                    ) : (
                      <>
                        <IconPlayerPlay className="size-3.5" />
                        Rehearse Voiceover
                      </>
                    )}
                  </Button>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {currentSlide.narrationScript}
                </p>
              </div>
            </div>

            {courseId && lessons.length > 0 && (
              <div className="flex flex-wrap items-end gap-3 rounded-lg border p-3 bg-background">
                <div className="flex-1 min-w-[200px] space-y-1.5">
                  <Label htmlFor="m18-lesson-select">Save Approved Deck to Lesson</Label>
                  <select
                    id="m18-lesson-select"
                    value={selectedLessonId}
                    onChange={(e) => setSelectedLessonId(Number(e.target.value))}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
                  >
                    {lessons.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({l.status ?? 'draft'})
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  disabled={isPending || !selectedLessonId}
                  onClick={handleSaveToLesson}
                >
                  Approve &amp; Save to Lesson
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
