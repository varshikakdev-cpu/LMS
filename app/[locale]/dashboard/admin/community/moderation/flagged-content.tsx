'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { IconUser, IconEyeOff, IconEye, IconX } from '@tabler/icons-react'
import { toast } from 'sonner'
import { moderateFlag } from '@/app/actions/admin/community'
import { useRouter } from 'next/navigation'
import { formatDistanceToNow } from 'date-fns'

interface Flag {
  id: string
  post_id: string | null
  comment_id: string | null
  reason: string
  reason_category?: string | null
  status: string
  created_at: string
  targetPreview?: string | null
  targetHidden?: boolean
  reporter: { id: string; full_name: string | null; avatar_url: string | null }
}

export function ModerationFlaggedContent({ flags }: { flags: Flag[] }) {
  const t = useTranslations('community.moderation')
  const router = useRouter()
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)

  async function handleModerate(flagId: string, action: 'dismissed' | 'hidden' | 'restored') {
    const decisionReason = reasons[flagId]?.trim() || `Moderator marked as ${action}`
    setBusyId(flagId)
    try {
      const result = await moderateFlag({
        flagId,
        action,
        reason: decisionReason,
        moderatorNote: notes[flagId],
      })
      if (result.success) {
        toast.success(t('flagReviewed'))
        router.refresh()
      } else {
        toast.error(result.error)
      }
    } finally {
      setBusyId(null)
    }
  }

  if (flags.length === 0) {
    return <p className="text-sm text-muted-foreground py-8 text-center">{t('noFlags')}</p>
  }

  return (
    <div className="space-y-4">
      {flags.map((flag) => (
        <div key={flag.id} className="space-y-3 rounded-lg border p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <Avatar className="h-8 w-8 shrink-0">
              <AvatarImage src={flag.reporter.avatar_url || undefined} />
              <AvatarFallback><IconUser size={14} /></AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium">
                  {t('reportedBy', { name: flag.reporter.full_name || 'User' })}
                </p>
                {flag.reason_category && (
                  <Badge variant="outline" className="text-xs capitalize">
                    {flag.reason_category.replace('_', ' ')}
                  </Badge>
                )}
                {flag.targetHidden && <Badge variant="secondary">Hidden</Badge>}
              </div>
              <p className="text-sm text-muted-foreground">
                {t('reportReason', { reason: flag.reason })}
              </p>
              {flag.targetPreview && (
                <div className="rounded-md bg-muted/60 p-2.5 text-xs text-foreground line-clamp-3">
                  {flag.targetPreview}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {formatDistanceToNow(new Date(flag.created_at), { addSuffix: true })}
              </p>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`mod-reason-${flag.id}`} className="text-xs">
                Moderation decision reason
              </Label>
              <Textarea
                id={`mod-reason-${flag.id}`}
                value={reasons[flag.id] ?? ''}
                onChange={(e) => setReasons((prev) => ({ ...prev, [flag.id]: e.target.value }))}
                placeholder="Reason recorded in audit log..."
                className="min-h-14 text-xs resize-none"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`mod-note-${flag.id}`} className="text-xs">
                Private moderator note (staff only)
              </Label>
              <Textarea
                id={`mod-note-${flag.id}`}
                value={notes[flag.id] ?? ''}
                onChange={(e) => setNotes((prev) => ({ ...prev, [flag.id]: e.target.value }))}
                placeholder="Internal note (not visible to reporters)..."
                className="min-h-14 text-xs resize-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={busyId === flag.id}
              onClick={() => handleModerate(flag.id, 'hidden')}
            >
              <IconEyeOff size={14} className="mr-1" />
              Hide Content
            </Button>
            {flag.targetHidden && (
              <Button
                size="sm"
                variant="outline"
                disabled={busyId === flag.id}
                onClick={() => handleModerate(flag.id, 'restored')}
              >
                <IconEye size={14} className="mr-1" />
                Restore Content
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busyId === flag.id}
              onClick={() => handleModerate(flag.id, 'dismissed')}
            >
              <IconX size={14} className="mr-1" />
              {t('dismissFlag')}
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}
