'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconLoader2, IconUpload } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTenant } from '@/components/tenant/tenant-provider'
import { uploadCourseVideo } from '@/lib/storage/lesson-video-upload'
import { createLesson } from '@/app/actions/teacher/lessons'
import { uploadLessonResource } from '@/app/actions/teacher/lesson-resources'
import type { ModuleLessonSummary, ModuleWithLessons } from '@/lib/curriculum/modules'

interface BulkImportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  courseId: number
  modules: ModuleWithLessons[]
  startingSequence: number
  onImported: (created: ModuleLessonSummary[]) => void
}

function titleFromFilename(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!base) return 'Untitled Lesson'
  return base.charAt(0).toUpperCase() + base.slice(1)
}

export function BulkImportModal({
  open,
  onOpenChange,
  courseId,
  modules,
  startingSequence,
  onImported,
}: BulkImportModalProps) {
  const tenant = useTenant()
  const inputRef = useRef<HTMLInputElement>(null)
  const [targetModuleId, setTargetModuleId] = useState<string>('__unassigned__')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [statusText, setStatusText] = useState<string>('')

  const handleImport = async () => {
    if (!tenant?.id || files.length === 0 || busy) return
    setBusy(true)
    const modId = targetModuleId === '__unassigned__' ? null : targetModuleId
    const created: ModuleLessonSummary[] = []
    let nextSeq = startingSequence

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const title = titleFromFilename(file.name)
        const isVideo =
          file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg|ogv)$/i.test(file.name)

        setStatusText(`Uploading ${i + 1}/${files.length}: ${file.name}…`)

        if (isVideo) {
          const uploadRes = await uploadCourseVideo(file, tenant.id, {
            onProgress: (pct) =>
              setStatusText(`Uploading ${i + 1}/${files.length}: ${file.name} (${pct}%)`),
          })
          if (!uploadRes.success) {
            toast.error(`${file.name}: ${uploadRes.error}`)
            continue
          }
          const lessonRes = await createLesson(courseId, {
            title,
            description: '',
            content: '',
            video_url: uploadRes.url,
            sequence: nextSeq++,
            publish: false,
            publish_at: '',
            ai_task_description: '',
            ai_task_instructions: '',
            is_preview: false,
            module_id: modId,
          })
          if (!lessonRes.success) {
            toast.error(`${file.name}: ${lessonRes.error}`)
            continue
          }
          created.push({
            id: lessonRes.data.lessonId,
            course_id: courseId,
            module_id: modId,
            title,
            sequence: nextSeq - 1,
            status: 'draft',
            is_preview: false,
            video_url: uploadRes.url,
            content: null,
          })
        } else {
          const lessonRes = await createLesson(courseId, {
            title,
            description: '',
            content: `Download or preview the attached resource: **${file.name}**.`,
            video_url: '',
            sequence: nextSeq++,
            publish: false,
            publish_at: '',
            ai_task_description: '',
            ai_task_instructions: '',
            is_preview: false,
            module_id: modId,
          })
          if (!lessonRes.success) {
            toast.error(`${file.name}: ${lessonRes.error}`)
            continue
          }
          const fd = new FormData()
          fd.append('file', file)
          const docRes = await uploadLessonResource(lessonRes.data.lessonId, fd)
          if (!docRes.success) {
            toast.error(`${file.name}: lesson created, upload failed (${docRes.error})`)
          }
          created.push({
            id: lessonRes.data.lessonId,
            course_id: courseId,
            module_id: modId,
            title,
            sequence: nextSeq - 1,
            status: 'draft',
            is_preview: false,
            video_url: null,
            content: `Download or preview the attached resource: **${file.name}**.`,
          })
        }
      }

      if (created.length > 0) {
        onImported(created)
        toast.success(`Imported ${created.length} draft lesson${created.length === 1 ? '' : 's'}`)
        setFiles([])
        onOpenChange(false)
      }
    } finally {
      setBusy(false)
      setStatusText('')
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Bulk Import Videos &amp; Documents</DialogTitle>
          <DialogDescription>
            Select multiple videos (MP4/WebM/MOV up to 500MB) or PDF/Office documents (up to 50MB) to auto-create draft lessons.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <Label>Destination Module</Label>
            <Select value={targetModuleId} onValueChange={(v) => setTargetModuleId(v ?? '__unassigned__')}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="__unassigned__">Unassigned lessons</SelectItem>
                  {modules.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.title}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div
            onClick={() => !busy && inputRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 px-4 py-8 text-center hover:bg-muted/40 transition-colors"
          >
            <input
              ref={inputRef}
              type="file"
              multiple
              accept="video/mp4,video/webm,video/quicktime,video/ogg,.pdf,.doc,.docx,.xls,.xlsx,.csv,image/*"
              className="hidden"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
              disabled={busy}
            />
            <IconUpload className="mb-2 h-7 w-7 text-muted-foreground" />
            <p className="text-sm font-medium">
              {files.length > 0 ? `${files.length} file(s) selected` : 'Click to choose multiple videos or documents'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Filenames become lesson titles automatically
            </p>
          </div>

          {files.length > 0 && (
            <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border bg-muted/20 p-2 text-xs">
              {files.map((f, idx) => (
                <li key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 truncate">
                  <span className="truncate font-medium">{titleFromFilename(f.name)}</span>
                  <span className="shrink-0 text-muted-foreground">{(f.size / (1024 * 1024)).toFixed(1)} MB</span>
                </li>
              ))}
            </ul>
          )}

          {statusText && (
            <p className="flex items-center gap-2 text-xs text-primary font-medium">
              <IconLoader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
              {statusText}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={busy || files.length === 0}>
            {busy && <IconLoader2 className="mr-1.5 h-3.5 w-3.5 motion-safe:animate-spin" />}
            {busy ? 'Importing…' : `Import ${files.length || ''} Lesson${files.length === 1 ? '' : 's'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
