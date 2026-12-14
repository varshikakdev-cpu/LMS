'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { FileText, Sparkles, Trash2, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  createDraftCourseFromBlueprint,
  extractCurriculumSourceAction,
  proposeCurriculumBlueprint,
  type CurriculumBlueprint,
} from '@/app/actions/teacher/ai-curriculum'

export function CurriculumBuilderPanel({
  defaultLanguage,
  onCourseCreated,
}: {
  defaultLanguage: 'en' | 'es' | 'ta'
  onCourseCreated?: (courseId: number) => void
}) {
  const [isPending, startTransition] = useTransition()
  const [topic, setTopic] = useState('')
  const [audience, setAudience] = useState('Beginners & Students')
  const [difficulty, setDifficulty] = useState<'beginner' | 'intermediate' | 'advanced'>('beginner')
  const [duration, setDuration] = useState('4 weeks')
  const [language, setLanguage] = useState<'en' | 'es' | 'ta'>(defaultLanguage)
  const [objectives, setObjectives] = useState('')
  const [prerequisites, setPrerequisites] = useState('')

  const [sourceFileName, setSourceFileName] = useState<string | null>(null)
  const [sourceText, setSourceText] = useState<string>('')
  const [sourceChars, setSourceChars] = useState(0)
  const [sourceTruncated, setSourceTruncated] = useState(false)

  const [blueprint, setBlueprint] = useState<CurriculumBlueprint | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string>('')
  const [createdCourseId, setCreatedCourseId] = useState<number | null>(null)

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const formData = new FormData()
    formData.append('file', file)
    startTransition(async () => {
      const res = await extractCurriculumSourceAction(formData)
      if (!res.ok || !res.text) {
        toast.error(res.error || 'Could not read document')
        setSourceFileName(null)
        setSourceText('')
        setSourceChars(0)
        setSourceTruncated(false)
        return
      }
      setSourceFileName(res.fileName ?? file.name)
      setSourceText(res.text)
      setSourceChars(res.charCount ?? res.text.length)
      setSourceTruncated(Boolean(res.truncated))
      toast.success(
        res.truncated
          ? `Loaded ${file.name} (${res.charCount ?? res.text.length} chars — truncated to limit)`
          : `Loaded ${file.name} (${res.charCount ?? res.text.length} chars)`,
      )
    })
  }

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault()
    setCreatedCourseId(null)
    startTransition(async () => {
      const res = await proposeCurriculumBlueprint({
        topic,
        audience,
        difficulty,
        duration,
        language,
        objectives,
        prerequisites,
        sourceText: sourceText || undefined,
        sourceFileName: sourceFileName || undefined,
      })
      if (!res.ok || !res.blueprint) {
        toast.error(res.error || 'Failed to generate curriculum blueprint')
        return
      }
      setBlueprint(res.blueprint)
      setIdempotencyKey(`curr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
      toast.success('Curriculum blueprint ready for review')
    })
  }

  const handleApproveCreate = () => {
    if (!blueprint) return
    startTransition(async () => {
      const res = await createDraftCourseFromBlueprint(blueprint, idempotencyKey)
      if (!res.ok || !res.courseId) {
        toast.error(res.error || 'Failed to create draft course')
        return
      }
      setCreatedCourseId(res.courseId)
      onCourseCreated?.(res.courseId)
      toast.success(`Created draft course with ${res.moduleCount} modules and ${res.lessonCount} lessons`)
    })
  }

  const removeLesson = (mIdx: number, lIdx: number) => {
    if (!blueprint) return
    const nextModules = blueprint.modules
      .map((m, idx) =>
        idx === mIdx ? { ...m, lessons: m.lessons.filter((_, i) => i !== lIdx) } : m,
      )
      .filter((m) => m.lessons.length > 0)
    setBlueprint({ ...blueprint, modules: nextModules })
  }

  return (
    <div className="space-y-4 overflow-y-auto pr-1">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" />
            Curriculum &amp; Document-Grounded Builder
          </CardTitle>
          <CardDescription>
            Generate an editable multi-module curriculum from a topic and optional PDF, Markdown, or TXT source material.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleGenerate} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ca-topic">Course Topic</Label>
              <Input
                id="ca-topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g., Full-Stack TypeScript & SQL Fundamentals"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-audience">Target Audience</Label>
              <Input id="ca-audience" value={audience} onChange={(e) => setAudience(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-duration">Duration</Label>
              <Input id="ca-duration" value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-difficulty">Difficulty</Label>
              <select
                id="ca-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-language">Course Language</Label>
              <select
                id="ca-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as typeof language)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                <option value="en">English</option>
                <option value="ta">Tamil (தமிழ்)</option>
                <option value="es">Spanish (Español)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-objectives">Learning Objectives (optional)</Label>
              <Input
                id="ca-objectives"
                value={objectives}
                onChange={(e) => setObjectives(e.target.value)}
                placeholder="Build REST APIs, design schemas..."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ca-prereq">Prerequisites (optional)</Label>
              <Input
                id="ca-prereq"
                value={prerequisites}
                onChange={(e) => setPrerequisites(e.target.value)}
                placeholder="Basic programming"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ca-source">Source Document (optional: PDF, .md, .txt up to 5 MB)</Label>
              <Input
                id="ca-source"
                type="file"
                accept=".pdf,.txt,.md,.markdown"
                onChange={handleFileChange}
              />
              {sourceFileName && (
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-primary" />
                  Grounded in {sourceFileName} ({sourceChars.toLocaleString()} chars extracted
                  {sourceTruncated ? ' — truncated to 24,000 char limit' : ''})
                </p>
              )}
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" disabled={isPending}>
                {isPending ? 'Generating...' : 'Generate Curriculum Preview'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {blueprint && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Review &amp; Edit Curriculum Blueprint</CardTitle>
              <Badge variant="secondary">Draft Only — Not Published</Badge>
            </div>
            <CardDescription>Edit titles or remove lessons before creating draft records.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Input
                value={blueprint.title}
                onChange={(e) => setBlueprint({ ...blueprint, title: e.target.value })}
                aria-label="Course title"
              />
              <Textarea
                value={blueprint.description}
                onChange={(e) => setBlueprint({ ...blueprint, description: e.target.value })}
                rows={2}
                className="text-xs"
                aria-label="Course description"
              />
            </div>

            <div className="space-y-3">
              {blueprint.modules.map((mod, mIdx) => (
                <div key={mIdx} className="rounded-lg border border-border p-3 space-y-2">
                  <Input
                    value={mod.title}
                    onChange={(e) => {
                      const next = [...blueprint.modules]
                      next[mIdx] = { ...mod, title: e.target.value }
                      setBlueprint({ ...blueprint, modules: next })
                    }}
                    className="font-semibold text-sm"
                  />
                  <div className="space-y-1.5 pl-2">
                    {mod.lessons.map((lesson, lIdx) => (
                      <div key={lIdx} className="flex items-center gap-2">
                        <Input
                          value={lesson.title}
                          onChange={(e) => {
                            const next = [...blueprint.modules]
                            const nextLessons = [...mod.lessons]
                            nextLessons[lIdx] = { ...lesson, title: e.target.value }
                            next[mIdx] = { ...mod, lessons: nextLessons }
                            setBlueprint({ ...blueprint, modules: next })
                          }}
                          className="text-xs h-8"
                        />
                        <span className="text-[11px] text-muted-foreground shrink-0">
                          {lesson.estimatedMinutes}m
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          onClick={() => removeLesson(mIdx, lIdx)}
                          aria-label={`Remove ${lesson.title}`}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <Button type="button" disabled={isPending} onClick={handleApproveCreate}>
                Approve &amp; Create Draft Course
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {createdCourseId && (
        <div className="rounded-lg border border-border bg-card p-3 text-sm flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4 text-primary" />
            Draft course created (#{createdCourseId}).
          </span>
          <Link
            href={`/dashboard/teacher/courses/${createdCourseId}`}
            className="text-xs font-semibold text-primary hover:underline"
          >
            Open in Course Editor →
          </Link>
        </div>
      )}
    </div>
  )
}
