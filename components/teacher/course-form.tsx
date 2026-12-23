'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useDebouncedImagePreview } from '@/lib/media/preview-url'
import { createCourse, updateCourse, checkCourseLimit } from '@/app/actions/teacher/courses'
import { ImagePicker } from '@/components/teacher/image-picker'
import { useTenant } from '@/components/tenant/tenant-provider'
import { isDirectVideoUrl, uploadCourseVideo } from '@/lib/storage/lesson-video-upload'
import { getEmbedUrl, VIDEO_IFRAME_ALLOW } from '@/lib/video/embed'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { IconLoader2, IconArrowLeft, IconAlertTriangle, IconUpload, IconX } from '@tabler/icons-react'
import Link from 'next/link'

interface Category {
  id: number
  name: string
}

interface CourseFormProps {
  categories: Category[]
  initialData?: {
    course_id: number
    title: string
    description: string | null
    thumbnail_url: string | null
    trailer_url?: string | null
    category_id: number | null
    status: 'draft' | 'published' | 'archived'
    learning_objectives: string[] | null
    estimated_duration_minutes: number | null
  }
}

export function CourseForm({ categories, initialData }: CourseFormProps) {
  const router = useRouter()
  const t = useTranslations('dashboard.teacher.courseForm')
  const tenant = useTenant()
  const trailerInputRef = useRef<HTMLInputElement>(null)
  const trailerAbortRef = useRef<AbortController | null>(null)
  const [loading, setLoading] = useState(false)
  const [uploadingTrailer, setUploadingTrailer] = useState(false)
  const [trailerProgress, setTrailerProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [limitInfo, setLimitInfo] = useState<{
    canCreate: boolean
    currentCount: number
    limit: number
    plan: string
  } | null>(null)

  const [formData, setFormData] = useState({
    title: initialData?.title || '',
    description: initialData?.description || '',
    thumbnail_url: initialData?.thumbnail_url || '',
    trailer_url: initialData?.trailer_url || '',
    category_id: initialData?.category_id?.toString() || '',
    status: initialData?.status || 'draft',
    learning_objectives: (initialData?.learning_objectives ?? []).join('\n'),
    estimated_duration_minutes: initialData?.estimated_duration_minutes?.toString() || '',
  })
  const thumbnailPreview = useDebouncedImagePreview(formData.thumbnail_url)

  // Base UI's Select shows the raw value in the closed trigger unless it is
  // given an items map to look the label up in, which is why the status field
  // read "draft" instead of "Borrador" (#726).
  const categoryItems = categories.map((category) => ({
    value: category.id.toString(),
    label: category.name,
  }))
  const statusItems = [
    { value: 'draft', label: t('statusOptions.draft') },
    { value: 'published', label: t('statusOptions.published') },
    { value: 'archived', label: t('statusOptions.archived') },
  ]

  // Check course limit on mount for new courses
  useEffect(() => {
    if (!initialData) {
      checkCourseLimit().then(setLimitInfo)
    }
  }, [initialData])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const courseData = {
        title: formData.title,
        description: formData.description || null,
        thumbnail_url: formData.thumbnail_url || null,
        trailer_url: formData.trailer_url.trim() || null,
        category_id: formData.category_id ? parseInt(formData.category_id) : null,
        status: formData.status as 'draft' | 'published' | 'archived',
        learning_objectives: formData.learning_objectives
          .split('\n')
          .map((objective) => objective.trim())
          .filter(Boolean),
        estimated_duration_minutes: formData.estimated_duration_minutes
          ? parseInt(formData.estimated_duration_minutes)
          : null,
      }

      if (initialData) {
        // Update existing course
        await updateCourse(initialData.course_id, courseData)
        toast.success(t(formData.status === 'published' ? 'savedPublished' : 'saved'))
        router.push(`/dashboard/teacher/courses/${initialData.course_id}`)
      } else {
        // Create new course, then go straight to its first lesson (#675):
        // the course overview has nothing to show until a lesson exists.
        const course = await createCourse(courseData)
        router.push(`/dashboard/teacher/courses/${course.course_id}/lessons/new?from=new-course`)
      }
    } catch (err) {
      console.error('Error saving course:', err)
      setError(err instanceof Error ? err.message : t('saveError'))
      setLoading(false)
    }
  }

  // Show limit reached error for new courses
  if (!initialData && limitInfo && !limitInfo.canCreate) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('details')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <Alert variant="destructive">
            <IconAlertTriangle className="h-4 w-4" />
            <AlertTitle>{t('limitReached')}</AlertTitle>
            <AlertDescription>
              {t('limitReachedDesc', { plan: limitInfo.plan, limit: limitInfo.limit, current: limitInfo.currentCount })}
            </AlertDescription>
          </Alert>
          <div className="flex gap-3">
            <Link href="/dashboard/teacher" className="flex-1">
              <Button type="button" variant="outline" className="w-full">
                <IconArrowLeft className="mr-2 h-4 w-4" />
                {t('actions.cancel')}
              </Button>
            </Link>
            <Link href="/pricing" className="flex-1">
              <Button className="w-full">
                {t('upgradePlan')}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <form onSubmit={handleSubmit}>
      <Card>
        <CardHeader>
          <CardTitle>{t('details')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Show warning if approaching limit */}
          {!initialData && limitInfo && limitInfo.canCreate && limitInfo.currentCount / limitInfo.limit > 0.8 && (
            <Alert>
              <IconAlertTriangle className="h-4 w-4" />
              <AlertTitle>{t('approachingLimit')}</AlertTitle>
              <AlertDescription>
                {t('approachingLimitDesc', { current: limitInfo.currentCount, limit: limitInfo.limit, plan: limitInfo.plan })}
              </AlertDescription>
            </Alert>
          )}

          {error && (
            <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
              <p className="text-sm text-destructive">{error}</p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="title">
              {t('titleLabel')} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="title"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder={t('titlePlaceholder')}
              maxLength={100}
              required
            />
            {formData.title.length > 80 && (
              <p className="text-xs text-muted-foreground">{formData.title.length}/100</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">{t('descriptionLabel')}</Label>
            <Textarea
              id="description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder={t('descriptionPlaceholder')}
              rows={4}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="learning_objectives">{t('objectivesLabel')}</Label>
            <Textarea
              id="learning_objectives"
              value={formData.learning_objectives}
              onChange={(e) =>
                setFormData({ ...formData, learning_objectives: e.target.value })
              }
              placeholder={t('objectivesPlaceholder')}
              rows={5}
            />
            <p className="text-xs text-muted-foreground">{t('objectivesHint')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="estimated_duration_minutes">{t('durationLabel')}</Label>
            <Input
              id="estimated_duration_minutes"
              type="number"
              min={1}
              step={1}
              value={formData.estimated_duration_minutes}
              onChange={(e) =>
                setFormData({ ...formData, estimated_duration_minutes: e.target.value })
              }
              placeholder={t('durationPlaceholder')}
            />
            <p className="text-xs text-muted-foreground">{t('durationHint')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="thumbnail_url">{t('thumbnailLabel')}</Label>
            {thumbnailPreview.previewUrl && (
              <div className="relative w-full max-w-sm overflow-hidden rounded-lg border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumbnailPreview.previewUrl}
                  alt={t('thumbnailLabel')}
                  className="aspect-video w-full object-cover"
                  onError={thumbnailPreview.markFailed}
                />
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="absolute right-2 top-2 h-7 w-7 p-0"
                  aria-label={t('removeImage')}
                  onClick={() => setFormData({ ...formData, thumbnail_url: '' })}
                >
                  <IconX className="h-4 w-4" />
                </Button>
              </div>
            )}
            <div className="flex items-center gap-3">
              <ImagePicker
                onSelect={(url) => setFormData((prev) => ({ ...prev, thumbnail_url: url }))}
                trigger={
                  <Button type="button" variant="outline">
                    <IconUpload className="mr-2 h-4 w-4" />
                    {t('uploadImage')}
                  </Button>
                }
              />
              <span className="text-xs text-muted-foreground">{t('orPasteUrl')}</span>
            </div>
            <Input
              id="thumbnail_url"
              type="text"
              value={formData.thumbnail_url}
              onChange={(e) =>
                setFormData({ ...formData, thumbnail_url: e.target.value })
              }
              placeholder={t('thumbnailPlaceholder')}
            />
            <p className="text-xs text-muted-foreground">
              {t('thumbnailHint')}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="trailer_url">{t('trailerLabel')}</Label>
            {(() => {
              const trailerEmbed = getEmbedUrl(formData.trailer_url)
              const trailerDirect = !trailerEmbed && isDirectVideoUrl(formData.trailer_url)
              if (trailerDirect) {
                return (
                  <div className="relative w-full max-w-sm overflow-hidden rounded-lg border bg-black">
                    <video
                      src={formData.trailer_url}
                      controls
                      playsInline
                      preload="metadata"
                      className="aspect-video w-full"
                    />
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      className="absolute right-2 top-2 h-7 w-7 p-0"
                      aria-label={t('trailerRemove')}
                      onClick={() => setFormData({ ...formData, trailer_url: '' })}
                    >
                      <IconX className="h-4 w-4" />
                    </Button>
                  </div>
                )
              }
              if (trailerEmbed) {
                return (
                  <div className="relative w-full max-w-sm overflow-hidden rounded-lg border bg-black">
                    <iframe
                      src={trailerEmbed}
                      title={t('trailerLabel')}
                      allow={VIDEO_IFRAME_ALLOW}
                      allowFullScreen
                      referrerPolicy="strict-origin-when-cross-origin"
                      className="aspect-video w-full border-0"
                    />
                  </div>
                )
              }
              return null
            })()}
            <input
              ref={trailerInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/ogg"
              className="hidden"
              data-testid="course-trailer-file-input"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file || !tenant?.id) return
                const controller = new AbortController()
                trailerAbortRef.current = controller
                setUploadingTrailer(true)
                setTrailerProgress(0)
                try {
                  const res = await uploadCourseVideo(file, tenant.id, {
                    onProgress: (pct) => setTrailerProgress(pct),
                    signal: controller.signal,
                  })
                  if (res.success) {
                    setFormData((prev) => ({ ...prev, trailer_url: res.url }))
                  } else if (res.error !== 'Upload cancelled') {
                    toast.error(res.error)
                  }
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : t('trailerUploadError'))
                } finally {
                  trailerAbortRef.current = null
                  setUploadingTrailer(false)
                  setTrailerProgress(null)
                  if (trailerInputRef.current) trailerInputRef.current.value = ''
                }
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={uploadingTrailer}
                data-testid="course-trailer-upload-btn"
                onClick={() => trailerInputRef.current?.click()}
              >
                {uploadingTrailer ? (
                  <IconLoader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />
                ) : (
                  <IconUpload className="mr-2 h-4 w-4" />
                )}
                {uploadingTrailer
                  ? `${t('trailerUploading')}${trailerProgress !== null ? ` ${trailerProgress}%` : ''}`
                  : t('trailerUpload')}
              </Button>
              {uploadingTrailer && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => trailerAbortRef.current?.abort()}
                >
                  <IconX className="mr-1 h-4 w-4" />
                  Cancel
                </Button>
              )}
              <span className="text-xs text-muted-foreground">{t('orPasteUrl')}</span>
            </div>
            {uploadingTrailer && trailerProgress !== null && (
              <div className="w-full max-w-sm">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all duration-150"
                    style={{ width: `${trailerProgress}%` }}
                  />
                </div>
              </div>
            )}
            <Input
              id="trailer_url"
              type="text"
              value={formData.trailer_url}
              onChange={(e) =>
                setFormData({ ...formData, trailer_url: e.target.value })
              }
              placeholder={t('trailerPlaceholder')}
            />
            <p className="text-xs text-muted-foreground">{t('trailerHint')}</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="category">{t('categoryLabel')}</Label>
            <Select
              items={categoryItems}
              value={formData.category_id || undefined}
              onValueChange={(value) =>
                setFormData({ ...formData, category_id: value || '' })
              }
            >
              <SelectTrigger id="category">
                <SelectValue placeholder={t('categoryPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id.toString()}>
                    {category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="status">{t('statusLabel')}</Label>
            <Select
              items={statusItems}
              value={formData.status}
              onValueChange={(value) =>
                setFormData({ ...formData, status: value as 'draft' | 'published' | 'archived' })
              }
            >
              <SelectTrigger id="status">
                <SelectValue placeholder={t('statusPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {statusItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {formData.status === 'draft' && t('statusHints.draft')}
              {formData.status === 'published' && t('statusHints.published')}
              {formData.status === 'archived' && t('statusHints.archived')}
            </p>
          </div>

          <div className="flex gap-3 pt-4">
            <Link href="/dashboard/teacher" className="flex-1">
              <Button type="button" variant="outline" className="w-full" disabled={loading}>
                <IconArrowLeft className="mr-2 h-4 w-4" />
                {t('actions.cancel')}
              </Button>
            </Link>
            <Button type="submit" className="flex-1" disabled={loading}>
              {loading && <IconLoader2 className="mr-2 h-4 w-4 motion-safe:animate-spin" />}
              {initialData ? t('actions.update') : t('actions.create')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  )
}
