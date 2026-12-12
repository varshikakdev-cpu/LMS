'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type {
  AristotleGuidedAction,
  AristotleLearningMode,
} from '@/lib/ai/aristotle-modes'
import type { AristotleGuardedMessage } from './aristotle-tutor-controls'

const SESSION_STORAGE_PREFIX = 'makt_aristotle_temp_'

export function clearAllAristotleClientSessions() {
  if (typeof window === 'undefined') return
  try {
    const keys: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i)
      if (k && k.startsWith(SESSION_STORAGE_PREFIX)) keys.push(k)
    }
    for (const k of keys) window.sessionStorage.removeItem(k)
  } catch {
    // ignore storage restrictions
  }
}

export interface AristotleSessionSummary {
  session_id: string
  summary: string | null
  started_at: string
}

export function useAristotleGuardedChat(params: {
  courseId: number
  contextPage?: string | null
}) {
  const locale = useLocale()
  const t = useTranslations('aristotle')

  const [mode, setMode] = useState<AristotleLearningMode>('tutor_assistance')
  const [hintLevel, setHintLevel] = useState<number>(1)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [sessions, setSessions] = useState<AristotleSessionSummary[]>([])
  const [messages, setMessages] = useState<AristotleGuardedMessage[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isSimulated, setIsSimulated] = useState(false)
  const [budgetNotice, setBudgetNotice] = useState<string | null>(null)
  const [lastTurn, setLastTurn] = useState<{
    query: string
    guidedAction?: AristotleGuidedAction
    hintLevel?: number
  } | null>(null)

  const abortRef = useRef<AbortController | null>(null)

  // Clear temporary client history on storage reset / logout
  useEffect(() => {
    const storageKey = `${SESSION_STORAGE_PREFIX}${params.courseId}`
    try {
      const raw = window.sessionStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw) as AristotleGuardedMessage[]
        if (Array.isArray(parsed)) setMessages(parsed)
      }
    } catch {
      // ignore
    }
  }, [params.courseId])

  useEffect(() => {
    const storageKey = `${SESSION_STORAGE_PREFIX}${params.courseId}`
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)))
    } catch {
      // ignore
    }
  }, [messages, params.courseId])

  const cancel = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
      setIsLoading(false)
    }
  }, [])

  const sendTurn = useCallback(
    async (
      query: string,
      options?: { guidedAction?: AristotleGuidedAction; nextHintLevel?: number }
    ) => {
      const trimmed = query.trim()
      if (!trimmed || isLoading) return

      const effectiveHint =
        options?.nextHintLevel ??
        (options?.guidedAction === 'next_hint' ? Math.min(3, hintLevel) : hintLevel)

      setLastTurn({
        query: trimmed,
        guidedAction: options?.guidedAction,
        hintLevel: effectiveHint,
      })
      setBudgetNotice(null)

      const userMsg: AristotleGuardedMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        mode,
        guidedAction: options?.guidedAction ?? null,
      }
      setMessages((prev) => [...prev, userMsg])
      setIsLoading(true)

      const controller = new AbortController()
      abortRef.current = controller

      try {
        const res = await fetch('/api/aristotle/tutor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            courseId: params.courseId,
            query: trimmed,
            mode,
            guidedAction: options?.guidedAction,
            hintLevel: effectiveHint,
            locale,
            sessionId,
            contextPage: params.contextPage ?? null,
          }),
        })

        const data = await res.json().catch(() => ({}))
        if (typeof data.sessionId === 'string' && data.sessionId) {
          setSessionId(data.sessionId)
        }
        if (typeof data.isSimulated === 'boolean') {
          setIsSimulated(data.isSimulated)
        }

        if (res.status === 429 || data.status === 'BUDGET_EXCEEDED') {
          const reason = data.budgetReason || t('status.budgetExceeded')
          setBudgetNotice(reason)
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: reason,
              isSimulated: Boolean(data.isSimulated),
              errorCode: 'BUDGET_EXCEEDED',
              errorMessage: reason,
            },
          ])
          return
        }

        if (!res.ok) {
          const errMsg = data.error || t('toast.error')
          toast.error(errMsg)
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: errMsg,
              isSimulated: Boolean(data.isSimulated),
              errorCode: res.status === 403 ? 'UNAUTHORIZED' : 'ERROR',
              errorMessage: errMsg,
            },
          ])
          return
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.text || '',
            citations: Array.isArray(data.citations) ? data.citations : [],
            retrievalStatus: data.retrievalStatus ?? data.status,
            isSimulated: Boolean(data.isSimulated),
            mode,
            guidedAction: options?.guidedAction ?? null,
            hintLevel: effectiveHint,
          },
        ])

        if (options?.guidedAction === 'next_hint') {
          setHintLevel((prev) => Math.min(3, prev + 1))
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              text: t('status.cancelled'),
              errorCode: 'CANCELLED',
            },
          ])
        } else {
          toast.error(t('toast.error'))
        }
      } finally {
        abortRef.current = null
        setIsLoading(false)
      }
    },
    [hintLevel, isLoading, locale, mode, params.contextPage, params.courseId, sessionId, t]
  )

  const retryLastTurn = useCallback(() => {
    if (!lastTurn || isLoading) return
    void sendTurn(lastTurn.query, {
      guidedAction: lastTurn.guidedAction,
      nextHintLevel: lastTurn.hintLevel,
    })
  }, [isLoading, lastTurn, sendTurn])

  const resetSession = useCallback(() => {
    cancel()
    setSessionId(null)
    setMessages([])
    setHintLevel(1)
    setBudgetNotice(null)
    setLastTurn(null)
    try {
      window.sessionStorage.removeItem(`${SESSION_STORAGE_PREFIX}${params.courseId}`)
    } catch {
      // ignore
    }
  }, [cancel, params.courseId])

  const refreshSessions = useCallback(async () => {
    try {
      const res = await fetch(`/api/aristotle/sessions?courseId=${params.courseId}`)
      if (!res.ok) return
      const data = (await res.json()) as { sessions?: AristotleSessionSummary[] }
      if (Array.isArray(data.sessions)) {
        setSessions(data.sessions)
      }
    } catch {
      // ignore offline/transient fetch errors
    }
  }, [params.courseId])

  const loadSession = useCallback(
    async (targetSessionId: string) => {
      try {
        const res = await fetch(
          `/api/aristotle/sessions?courseId=${params.courseId}&sessionId=${encodeURIComponent(targetSessionId)}`,
        )
        if (!res.ok) return
        const data = (await res.json()) as {
          messages?: Array<{
            message_id: string
            role: 'user' | 'assistant'
            content: string
          }>
        }
        if (Array.isArray(data.messages)) {
          setSessionId(targetSessionId)
          setMessages(
            data.messages.map((m) => ({
              id: m.message_id,
              role: m.role,
              text: m.content,
            })),
          )
        }
      } catch {
        toast.error(t('toast.error'))
      }
    },
    [params.courseId, t],
  )

  const deleteSession = useCallback(
    async (targetSessionId: string) => {
      try {
        const res = await fetch(
          `/api/aristotle/sessions?sessionId=${encodeURIComponent(targetSessionId)}`,
          { method: 'DELETE' },
        )
        if (!res.ok) return
        setSessions((prev) => prev.filter((s) => s.session_id !== targetSessionId))
        if (sessionId === targetSessionId) {
          setSessionId(null)
          setMessages([])
        }
      } catch {
        toast.error(t('toast.error'))
      }
    },
    [sessionId, t],
  )

  return {
    mode,
    setMode,
    hintLevel,
    sessionId,
    sessions,
    messages,
    isLoading,
    isSimulated,
    budgetNotice,
    canRetry: Boolean(lastTurn) && !isLoading,
    sendTurn,
    cancel,
    retryLastTurn,
    resetSession,
    refreshSessions,
    loadSession,
    deleteSession,
  }
}
