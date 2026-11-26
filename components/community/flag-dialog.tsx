'use client'

import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { createFlag, type FlagReasonCategory } from '@/app/actions/community'

interface FlagDialogProps {
  targetType: 'post' | 'comment'
  targetId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

const FLAG_CATEGORY_OPTIONS: Array<{ value: FlagReasonCategory; label: string }> = [
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'spam', label: 'Spam or self-promotion' },
  { value: 'misinformation', label: 'Misinformation' },
  { value: 'child_safety', label: 'Child / minor safety concern' },
  { value: 'other', label: 'Other' },
]

export function FlagDialog({ targetType, targetId, open, onOpenChange }: FlagDialogProps) {
  const t = useTranslations('community')
  const [reasonCategory, setReasonCategory] = useState<FlagReasonCategory>('inappropriate')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit() {
    if (!reason.trim()) return

    setSubmitting(true)
    try {
      const result = await createFlag(targetType, targetId, reason.trim(), reasonCategory)
      if (result.success) {
        toast.success(t('flagSubmitted'))
        setReason('')
        onOpenChange(false)
      } else {
        toast.error(result.error || t('errorPosting'))
      }
    } catch {
      toast.error(t('errorPosting'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('flagTitle')}</DialogTitle>
          <DialogDescription>{t('flagDescription')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="flag-category">Category</Label>
            <select
              id="flag-category"
              aria-label="Report category"
              value={reasonCategory}
              onChange={(e) => setReasonCategory(e.target.value as FlagReasonCategory)}
              className="w-full h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {FLAG_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="flag-reason">{t('flagReason')}</Label>
            <Textarea
              id="flag-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('flagDescription')}
              className="min-h-[100px] resize-none"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
            {t('cancel')}
          </Button>
          <Button onClick={handleSubmit} disabled={submitting || !reason.trim()}>
            {t('flagSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
