'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconArrowRight, IconNotes, IconSearch } from '@tabler/icons-react'

export interface StudentNoteItem {
  id: string
  courseId: number
  courseTitle: string
  lessonId: number
  lessonTitle: string
  lessonSequence: number
  content: string
  updatedAt: string
  href: string
}

export function NotesHubClient({ notes }: { notes: StudentNoteItem[] }) {
  const [query, setQuery] = useState('')
  const [selectedCourseId, setSelectedCourseId] = useState<number | 'all'>('all')

  const courses = useMemo(() => {
    const map = new Map<number, string>()
    for (const n of notes) {
      map.set(n.courseId, n.courseTitle)
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }))
  }, [notes])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return notes.filter((n) => {
      if (selectedCourseId !== 'all' && n.courseId !== selectedCourseId) return false
      if (!q) return true
      return (
        n.content.toLowerCase().includes(q) ||
        n.lessonTitle.toLowerCase().includes(q) ||
        n.courseTitle.toLowerCase().includes(q)
      )
    })
  }, [notes, query, selectedCourseId])

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes by keyword, lesson, or course..."
            className="pl-9"
            data-testid="notes-hub-search"
          />
        </div>
        {courses.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={selectedCourseId === 'all' ? 'default' : 'outline'}
              onClick={() => setSelectedCourseId('all')}
            >
              All Courses
            </Button>
            {courses.map((c) => (
              <Button
                key={c.id}
                type="button"
                size="sm"
                variant={selectedCourseId === c.id ? 'default' : 'outline'}
                onClick={() => setSelectedCourseId(c.id)}
              >
                {c.title}
              </Button>
            ))}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <IconNotes className="h-6 w-6" />
            </div>
            <p className="font-medium">
              {notes.length === 0 ? 'No study notes yet' : 'No notes match your search'}
            </p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Open any lesson and click the Notes button (or press Alt+N) to take notes while studying.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((note) => (
            <Card key={note.id} className="flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Badge variant="secondary" className="mb-1.5 text-[11px]">
                      {note.courseTitle}
                    </Badge>
                    <CardTitle className="text-base truncate">
                      Lesson {note.lessonSequence}: {note.lessonTitle}
                    </CardTitle>
                  </div>
                </div>
                <CardDescription className="text-xs">
                  Updated {new Date(note.updatedAt).toLocaleDateString()}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-sm leading-relaxed text-foreground/90">
                  {note.content}
                </p>
                <div className="flex justify-end">
                  <Link href={note.href}>
                    <Button size="sm" variant="outline">
                      Open Lesson
                      <IconArrowRight className="ml-1.5 h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
