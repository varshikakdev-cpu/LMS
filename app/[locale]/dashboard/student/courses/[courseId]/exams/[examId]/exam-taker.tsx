'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEventListener } from 'usehooks-ts'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  IconClock,
  IconLoader2,
  IconChevronLeft,
  IconChevronRight,
  IconSend,
  IconFileText,
  IconMessageChatbot,
  IconCheck,
  IconDeviceFloppy,
} from '@tabler/icons-react'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { PageShell } from '@/components/dashboard/page-shell'
import { useAnalytics } from '@/lib/analytics/client'
import { ANALYTICS_EVENTS } from '@/lib/analytics/events'
import { saveExamAttemptProgress, submitExamAttempt } from '@/app/actions/student/assessment'

interface Question {
  id: number
  text: string
  type: 'multiple_choice' | 'true_false' | 'free_text' | 'multi_select' | 'short_answer'
  options: { id: number; text: string }[]
}

interface ExamTakerProps {
  examId: number
  courseId: number
  title: string
  description: string | null
  duration: number | null
  questions: Question[]
  attemptId?: string
  expiresAt?: string
  savedAnswers?: Record<number | string, string>
  maxAttempts?: number | null
  passingScorePercentage?: number
}

export function ExamTaker({
  examId,
  courseId,
  title,
  duration,
  questions,
  attemptId,
  expiresAt,
  savedAnswers,
}: ExamTakerProps) {
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<number, string>>(() => {
    const initial: Record<number, string> = {}
    if (savedAnswers) {
      for (const [k, v] of Object.entries(savedAnswers)) {
        initial[Number(k)] = typeof v === 'string' ? v : JSON.stringify(v)
      }
    }
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem(`makt_exam_autosave_${examId}`)
        if (stored) {
          const parsed = JSON.parse(stored)
          if (parsed && typeof parsed === 'object') {
            Object.assign(initial, parsed)
          }
        }
      } catch {}
    }
    return initial
  })
  const [submitting, setSubmitting] = useState(false)
  const [lastAutosaved, setLastAutosaved] = useState<string | null>(null)

  // Server-authoritative timer: derived from expiresAt deadline
  const [timeLeft, setTimeLeft] = useState<number | null>(() => {
    if (expiresAt) {
      return Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
    }
    return duration ? duration * 60 : null
  })

  const t = useTranslations('components.examTaker')
  const router = useRouter()
  const supabase = createClient()
  const analytics = useAnalytics()

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  // Persist answers to localStorage on every change
  useEffect(() => {
    if (Object.keys(answers).length > 0) {
      try {
        localStorage.setItem(`makt_exam_autosave_${examId}`, JSON.stringify(answers))
      } catch {}
    }
  }, [answers, examId])

  // Debounced server-side autosave
  useEffect(() => {
    if (!attemptId || Object.keys(answers).length === 0) return

    const timer = setTimeout(async () => {
      try {
        const res = await saveExamAttemptProgress(attemptId, answers)
        if (res.success && res.data.success) {
          setLastAutosaved(new Date().toLocaleTimeString())
        }
      } catch {}
    }, 2000)

    return () => clearTimeout(timer)
  }, [answers, attemptId])

  // Warn before leaving (refresh/close tab) with unsubmitted answers
  useEventListener('beforeunload', (e) => {
    if (Object.keys(answers).length === 0 || submitting) return
    e.preventDefault()
    e.returnValue = ''
  })

  const currentQuestion = questions[currentQuestionIndex]
  const isFirstQuestion = currentQuestionIndex === 0
  const isLastQuestion = currentQuestionIndex === questions.length - 1
  const answeredCount = Object.keys(answers).filter((k) => (answers[Number(k)] ?? '').trim().length > 0).length
  const progressPercent = questions.length > 0 ? (answeredCount / questions.length) * 100 : 0

  const handleAnswerChange = (questionId: number, value: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }))
  }

  const handleSubmit = useCallback(async () => {
    if (submitting) return
    setSubmitting(true)

    try {
      const { data: { session } } = await supabase.auth.getSession()
      const user = session?.user

      if (!user) {
        router.push('/auth/login')
        return
      }

      // If attemptId is present, use authoritative Assessment Engine submission action
      if (attemptId) {
        const result = await submitExamAttempt(attemptId, answers)
        if (!result.success) {
          toast.error(result.error)
          setSubmitting(false)
          return
        }

        // Clean up local autosave cache
        try {
          localStorage.removeItem(`makt_exam_autosave_${examId}`)
        } catch {}

        const data = result.data as { passed?: boolean }
        toast.success(data?.passed ? 'Assessment passed!' : 'Assessment submitted.')
        router.push(`/dashboard/student/courses/${courseId}/exams/${examId}/result`)
        return
      }

      // Backward compatible submission via RPC submit_exam
      const { data: submissionId, error: submitError } = await supabase.rpc('submit_exam', {
        p_exam_id: examId,
        p_answers: answers,
      })

      if (submitError || !submissionId) {
        console.error('Failed to submit exam:', submitError)
        toast.error(t('submitFailed'))
        setSubmitting(false)
        return
      }

      analytics.track(ANALYTICS_EVENTS.EXAM_SUBMITTED, {
        exam_id: examId,
        course_id: courseId,
        submission_id: submissionId,
        question_count: questions.length,
        answered_count: answeredCount,
        was_auto_submitted: timeLeft !== null && timeLeft <= 0,
      })

      try {
        localStorage.removeItem(`makt_exam_autosave_${examId}`)
      } catch {}

      // Trigger AI grading if enabled
      try {
        const { gradeExamWithAI } = await import('@/app/actions/exam-grading')
        await gradeExamWithAI({ examId, submissionId })
      } catch {}

      router.push(`/dashboard/student/courses/${courseId}/exams/${examId}/result`)
    } catch (error) {
      console.error('Submission error:', error)
      toast.error(t('submitFailed'))
      setSubmitting(false)
    }
  }, [submitting, attemptId, answers, examId, courseId, supabase, router, t, analytics, questions.length, answeredCount, timeLeft])

  // Server-authoritative timer countdown
  useEffect(() => {
    if (expiresAt) {
      const update = () => {
        const remaining = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
        setTimeLeft(remaining)
        if (remaining <= 0) {
          handleSubmit()
        }
      }
      update()
      const interval = setInterval(update, 1000)
      return () => clearInterval(interval)
    }

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev === null) return null
        if (prev <= 1) {
          clearInterval(timer)
          handleSubmit()
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => clearInterval(timer)
  }, [expiresAt, handleSubmit])

  if (questions.length === 0) {
    return (
      <PageShell variant="form" className="text-center">
        <div className="bg-card border rounded-3xl p-12 shadow-soft">
          <IconFileText className="mx-auto mb-6 h-16 w-16 text-muted-foreground/30" />
          <h2 className="text-2xl font-bold mb-2">{t('noQuestionsTitle')}</h2>
          <p className="text-muted-foreground mb-8 text-lg">{t('noQuestionsDescription')}</p>
          <Link href={`/dashboard/student/courses/${courseId}/exams`}>
            <Button variant="outline" className="h-12 px-8 font-bold">
              <IconChevronLeft className="mr-2 h-5 w-5" />
              {t('returnToAssessments')}
            </Button>
          </Link>
        </div>
      </PageShell>
    )
  }

  return (
    <PageShell variant="form" className="flex flex-col">
      <div className="flex-1 flex flex-col gap-8">
        {/* Top bar with stats and timer */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 sticky top-4 z-20">
          <div className="bg-background/80 backdrop-blur-md border border-muted-foreground/10 rounded-2xl p-4 flex flex-1 items-center gap-6 shadow-xl">
            <div className="p-3 rounded-xl bg-brand-tint text-brand-text">
              <IconFileText size={20} />
            </div>
            <div className="flex-1 space-y-1">
              <h1 className="font-bold tracking-tight line-clamp-1">{title}</h1>
              <div className="flex items-center gap-4">
                <span className="text-xs font-bold text-muted-foreground flex items-center gap-1.5 uppercase tracking-wider">
                  {t('progress', { answered: answeredCount, total: questions.length })}
                </span>
                <Progress value={progressPercent} className="h-1.5 w-24" />
                {lastAutosaved && (
                  <span className="hidden sm:flex items-center gap-1 text-[11px] text-muted-foreground/80">
                    <IconDeviceFloppy size={12} />
                    Saved {lastAutosaved}
                  </span>
                )}
              </div>
            </div>
          </div>

          {timeLeft !== null && (
            <div
              className={cn(
                'p-4 rounded-2xl flex items-center gap-3 shadow-xl border animate-pulse-subtle',
                timeLeft < 300
                  ? 'bg-destructive text-destructive-foreground border-destructive/70'
                  : 'bg-card text-foreground border-muted-foreground/10'
              )}
            >
              <IconClock className={cn('h-5 w-5', timeLeft < 300 ? 'text-white' : 'text-muted-foreground')} />
              <div className="flex flex-col -space-y-1">
                <span className="text-[10px] font-black uppercase tracking-[0.2em] opacity-80">{t('timeLeft')}</span>
                <span className="font-mono text-xl font-black">{formatTime(timeLeft)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Question Quick-Jump Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-2 scrollbar-none">
          {questions.map((q, idx) => {
            const hasAnswer = Boolean((answers[q.id] ?? '').trim().length > 0)
            const isCurrent = idx === currentQuestionIndex

            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setCurrentQuestionIndex(idx)}
                className={cn(
                  'h-8 min-w-[2rem] px-2 rounded-lg font-mono text-xs font-bold transition-all border shrink-0',
                  isCurrent
                    ? 'border-primary bg-primary text-white shadow-md scale-105'
                    : hasAnswer
                      ? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/20'
                      : 'border-muted-foreground/20 bg-muted/30 text-muted-foreground hover:bg-muted/60'
                )}
              >
                {idx + 1}
              </button>
            )
          })}
        </div>

        {/* Question Card */}
        <div className="flex-1 flex flex-col gap-8">
          <Card className="border-none shadow-soft rounded-[32px] overflow-hidden flex-1 flex flex-col">
            <div className="h-2 w-full flex">
              {questions.map((_, i) => (
                <div
                  key={i}
                  className={cn(
                    'flex-1 transition-all duration-500',
                    i === currentQuestionIndex ? 'bg-primary' : i < currentQuestionIndex ? 'bg-primary/30' : 'bg-muted'
                  )}
                />
              ))}
            </div>

            <div className="flex-1 p-8 md:p-12 flex flex-col items-center justify-center max-w-3xl mx-auto w-full">
              <div className="w-full space-y-8 animate-in fade-in duration-500 motion-reduce:animate-none">
                <div className="flex items-center gap-3 text-brand-text font-black uppercase tracking-[0.2em] text-sm">
                  <span className="h-[1px] w-8 bg-current opacity-20" />
                  {t('question', { number: currentQuestionIndex + 1 })}
                </div>

                <h2 className="text-2xl md:text-3xl font-black leading-tight text-center md:text-left">
                  {currentQuestion.text}
                </h2>

                <div className="space-y-4 pt-4">
                  {/* Multiple Choice */}
                  {currentQuestion.type === 'multiple_choice' && (
                    <RadioGroup
                      value={answers[currentQuestion.id] || ''}
                      onValueChange={(value) => handleAnswerChange(currentQuestion.id, value)}
                      className="grid gap-3"
                    >
                      {currentQuestion.options.map((option) => (
                        <Label
                          key={option.id}
                          htmlFor={`option-${option.id}`}
                          className={cn(
                            'flex items-center gap-4 p-5 rounded-2xl border-2 cursor-pointer transition-all hover:border-primary/50',
                            answers[currentQuestion.id] === option.id.toString()
                              ? 'border-primary bg-primary/5 shadow-inner'
                              : 'border-muted-foreground/5 hover:bg-muted/30'
                          )}
                        >
                          <RadioGroupItem
                            value={option.id.toString()}
                            id={`option-${option.id}`}
                            className="h-6 w-6 border-2"
                          />
                          <span className="text-lg font-bold">{option.text}</span>
                        </Label>
                      ))}
                    </RadioGroup>
                  )}

                  {/* True / False */}
                  {currentQuestion.type === 'true_false' && (
                    <RadioGroup
                      value={answers[currentQuestion.id] || ''}
                      onValueChange={(value) => handleAnswerChange(currentQuestion.id, value)}
                      className="grid grid-cols-2 gap-4"
                    >
                      {(['true', 'false'] as const).map((val) => (
                        <Label
                          key={val}
                          htmlFor={val}
                          className={cn(
                            'flex flex-col items-center justify-center gap-4 p-8 rounded-2xl border-2 cursor-pointer transition-all',
                            answers[currentQuestion.id] === val
                              ? 'border-primary bg-primary/5 shadow-xl'
                              : 'border-muted-foreground/5 bg-background hover:bg-muted/30'
                          )}
                        >
                          <RadioGroupItem value={val} id={val} className="sr-only" />
                          <span className="text-2xl font-black">{t(val)}</span>
                          <div
                            className={cn(
                              'h-8 w-8 rounded-full border-2 flex items-center justify-center',
                              answers[currentQuestion.id] === val
                                ? 'bg-primary border-primary text-white'
                                : 'border-muted-foreground/20'
                            )}
                          >
                            {answers[currentQuestion.id] === val && <IconCheck size={20} stroke={4} />}
                          </div>
                        </Label>
                      ))}
                    </RadioGroup>
                  )}

                  {/* Multi-Select (Checkboxes) */}
                  {currentQuestion.type === 'multi_select' && (
                    <div className="grid gap-3">
                      {currentQuestion.options.map((option) => {
                        const raw = answers[currentQuestion.id] || ''
                        let selectedIds: string[] = []
                        try {
                          selectedIds = Array.isArray(JSON.parse(raw))
                            ? JSON.parse(raw).map(String)
                            : raw.split(',').map((s) => s.trim())
                        } catch {
                          selectedIds = raw.split(',').map((s) => s.trim())
                        }
                        const isSelected = selectedIds.includes(option.id.toString())

                        return (
                          <Label
                            key={option.id}
                            htmlFor={`option-${option.id}`}
                            onClick={(e) => {
                              e.preventDefault()
                              const next = isSelected
                                ? selectedIds.filter((id) => id !== option.id.toString())
                                : [...selectedIds, option.id.toString()]
                              handleAnswerChange(currentQuestion.id, JSON.stringify(next))
                            }}
                            className={cn(
                              'flex items-center gap-4 p-5 rounded-2xl border-2 cursor-pointer transition-all hover:border-primary/50',
                              isSelected
                                ? 'border-primary bg-primary/5 shadow-inner'
                                : 'border-muted-foreground/5 hover:bg-muted/30'
                            )}
                          >
                            <div
                              className={cn(
                                'h-6 w-6 rounded-md border-2 flex items-center justify-center transition-all',
                                isSelected ? 'bg-primary border-primary text-white' : 'border-muted-foreground/40'
                              )}
                            >
                              {isSelected && <IconCheck size={16} stroke={3} />}
                            </div>
                            <span className="text-lg font-bold">{option.text}</span>
                          </Label>
                        )
                      })}
                    </div>
                  )}

                  {/* Short Answer */}
                  {currentQuestion.type === 'short_answer' && (
                    <div className="space-y-3">
                      <input
                        type="text"
                        value={answers[currentQuestion.id] || ''}
                        onChange={(e) => handleAnswerChange(currentQuestion.id, e.target.value)}
                        placeholder="Type your answer here…"
                        className="w-full h-14 px-6 text-lg rounded-2xl border-2 border-muted-foreground/15 bg-background focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 shadow-inner"
                      />
                    </div>
                  )}

                  {/* Free Text */}
                  {currentQuestion.type === 'free_text' && (
                    <div className="space-y-2">
                      <Textarea
                        value={answers[currentQuestion.id] || ''}
                        onChange={(e) => handleAnswerChange(currentQuestion.id, e.target.value)}
                        placeholder={t('answerPlaceholder')}
                        className="min-h-[250px] p-6 text-lg rounded-3xl border-2 border-muted-foreground/10 focus-visible:ring-primary focus-visible:border-primary shadow-inner"
                      />
                      <p className="text-xs text-muted-foreground font-medium flex items-center gap-1.5 justify-end px-2">
                        <IconMessageChatbot size={14} />
                        {t('aiEvaluates')}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Footer Navigation */}
        <div className="flex items-center justify-between gap-4">
          <Button
            variant="ghost"
            size="lg"
            className="h-14 px-8 font-bold gap-2 text-muted-foreground hover:text-foreground"
            onClick={() => setCurrentQuestionIndex((prev) => prev - 1)}
            disabled={isFirstQuestion}
          >
            <IconChevronLeft size={20} stroke={3} />
            {t('previous')}
          </Button>

          <div className="flex gap-4">
            {isLastQuestion ? (
              <Button
                size="lg"
                data-testid="exam-finish-submit"
                className="h-14 px-10 font-bold bg-success text-success-foreground hover:bg-success/90 hover:shadow-xl hover:shadow-success/20 gap-2 transition-all"
                onClick={handleSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <IconLoader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <IconSend size={20} stroke={3} />
                )}
                {t('finishSubmit')}
              </Button>
            ) : (
              <Button
                size="lg"
                className="h-14 px-10 font-bold bg-primary hover:shadow-xl hover:shadow-primary/20 gap-2 transition-all"
                onClick={() => setCurrentQuestionIndex((prev) => prev + 1)}
              >
                {t('nextQuestion')}
                <IconChevronRight size={20} stroke={3} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </PageShell>
  )
}
