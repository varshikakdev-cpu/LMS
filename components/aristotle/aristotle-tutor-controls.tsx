'use client'

import Link from 'next/link'
import { useTranslations, useLocale } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import {
  ARISTOTLE_GUIDED_ACTIONS,
  ARISTOTLE_MODES,
  isSafeCitationUrl,
  type AristotleGuidedAction,
  type AristotleLearningMode,
} from '@/lib/ai/aristotle-modes'
import {
  IconBook,
  IconCode,
  IconClipboardCheck,
  IconCompass,
  IconAlertTriangle,
  IconLink,
  IconPlayerStop,
  IconRefresh,
  IconShieldLock,
} from '@tabler/icons-react'

export interface AristotleCitationItem {
  chunkId: string
  documentId: string
  courseId: number
  lessonId?: number | null
  sourceType: string
  sourceId: string
  sourceVersion: number
  sectionTitle: string | null
  documentTitle: string
  href: string
}

export interface AristotleGuardedMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  citations?: AristotleCitationItem[]
  retrievalStatus?: string
  isSimulated?: boolean
  mode?: AristotleLearningMode
  guidedAction?: AristotleGuidedAction | null
  hintLevel?: number
  errorCode?: 'BUDGET_EXCEEDED' | 'UNAUTHORIZED' | 'ERROR' | 'CANCELLED'
  errorMessage?: string
}

const MODE_ICONS: Record<AristotleLearningMode, typeof IconBook> = {
  tutor_assistance: IconBook,
  coding_guidance: IconCode,
  assessment_feedback: IconClipboardCheck,
  course_discovery: IconCompass,
}

export function AristotleModeSelector({
  mode,
  onChange,
  disabled,
}: {
  mode: AristotleLearningMode
  onChange: (mode: AristotleLearningMode) => void
  disabled?: boolean
}) {
  const t = useTranslations('aristotle')

  return (
    <div
      className="flex flex-wrap gap-1.5 px-4 py-2 border-b bg-muted/30"
      role="tablist"
      aria-label={t('modes.label')}
    >
      {ARISTOTLE_MODES.map((item) => {
        const Icon = MODE_ICONS[item]
        const active = mode === item
        return (
          <Button
            key={item}
            type="button"
            role="tab"
            aria-selected={active}
            variant={active ? 'default' : 'outline'}
            size="sm"
            disabled={disabled}
            onClick={() => onChange(item)}
            className={cn(
              'h-7 px-2.5 text-xs gap-1.5 whitespace-nowrap',
              !active && 'bg-background text-muted-foreground hover:text-foreground'
            )}
            data-testid={`aristotle-mode-${item}`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{t(`modes.${item}`)}</span>
          </Button>
        )
      })}
    </div>
  )
}

export function AristotleGuidedActions({
  onSelect,
  hintLevel,
  disabled,
}: {
  onSelect: (action: AristotleGuidedAction) => void
  hintLevel: number
  disabled?: boolean
}) {
  const t = useTranslations('aristotle')

  return (
    <div className="px-4 pt-2 flex flex-wrap items-center gap-1.5" data-testid="aristotle-guided-actions">
      {ARISTOTLE_GUIDED_ACTIONS.map((action) => (
        <Button
          key={action}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => onSelect(action)}
          className="h-6 px-2 text-[11px] rounded-full"
          data-testid={`aristotle-action-${action}`}
        >
          {t(`guidedActions.${action}`)}
          {action === 'next_hint' && (
            <span className="ml-1 text-[10px] opacity-75">({Math.min(3, hintLevel)}/3)</span>
          )}
        </Button>
      ))}
    </div>
  )
}

export function AristotleSimulatedBanner({ visible }: { visible: boolean }) {
  const t = useTranslations('aristotle')
  if (!visible) return null

  return (
    <div
      role="status"
      data-testid="aristotle-simulated-banner"
      className="mx-4 mt-2 flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground"
    >
      <IconAlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" />
      <span className="font-medium text-foreground">{t('simulated.badge')}</span>
      <span className="truncate">{t('simulated.description')}</span>
    </div>
  )
}

export function AristotlePrivacyNotice() {
  const t = useTranslations('aristotle')
  return (
    <div className="px-4 py-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground border-b bg-background">
      <IconShieldLock className="h-3 w-3 shrink-0" />
      <span>{t('privacyNotice')}</span>
    </div>
  )
}

export function AristotleCitationList({
  citations,
  retrievalStatus,
}: {
  citations?: AristotleCitationItem[]
  retrievalStatus?: string
}) {
  const t = useTranslations('aristotle')
  const locale = useLocale()
  const safeCitations = (citations ?? []).filter((c) => isSafeCitationUrl(c.href))

  if (retrievalStatus === 'INSUFFICIENT_EVIDENCE') {
    return (
      <div
        role="status"
        data-testid="aristotle-insufficient-evidence"
        className="mt-2 rounded-md border border-border bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground"
      >
        {t('status.insufficientEvidence')}
      </div>
    )
  }

  if (retrievalStatus === 'INDEX_PENDING' || retrievalStatus === 'SOURCE_UNAVAILABLE') {
    return (
      <div
        role="status"
        className="mt-2 rounded-md border border-border bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground"
      >
        {t('status.sourceUnavailable')}
      </div>
    )
  }

  if (safeCitations.length === 0) return null

  return (
    <div className="mt-2 space-y-1.5" data-testid="aristotle-citations">
      <p className="text-[11px] font-medium text-muted-foreground">{t('citationsTitle')}</p>
      <div className="flex flex-wrap gap-1.5">
        {safeCitations.map((c) => {
          const localizedHref = c.href.startsWith(`/${locale}/`)
            ? c.href
            : `/${locale}${c.href}`
          return (
            <Link
              key={c.chunkId}
              href={localizedHref}
              data-testid="aristotle-citation-link"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground hover:bg-muted transition-colors"
            >
              <IconLink className="h-3 w-3 text-muted-foreground shrink-0" />
              <span className="truncate max-w-[200px]">
                {c.documentTitle}
                {c.sectionTitle ? ` — ${c.sectionTitle}` : ''}
              </span>
              <Badge variant="secondary" className="text-[10px] px-1 py-0">
                {c.sourceType}
              </Badge>
            </Link>
          )
        })}
      </div>
    </div>
  )
}

export function AristotleTurnControls({
  isLoading,
  canRetry,
  onCancel,
  onRetry,
}: {
  isLoading: boolean
  canRetry: boolean
  onCancel: () => void
  onRetry: () => void
}) {
  const t = useTranslations('aristotle')
  if (!isLoading && !canRetry) return null

  return (
    <div className="flex items-center gap-1.5">
      {isLoading && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCancel}
          className="h-7 px-2 text-xs gap-1"
          data-testid="aristotle-cancel-btn"
        >
          <IconPlayerStop className="h-3.5 w-3.5" />
          <span>{t('cancel')}</span>
        </Button>
      )}
      {!isLoading && canRetry && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onRetry}
          className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
          data-testid="aristotle-retry-btn"
        >
          <IconRefresh className="h-3.5 w-3.5" />
          <span>{t('retry')}</span>
        </Button>
      )}
    </div>
  )
}
