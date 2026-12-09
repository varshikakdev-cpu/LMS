'use client'

import { useTranslations } from 'next-intl'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Slider } from '@/components/ui/slider'
import { IconChecklist } from '@tabler/icons-react'
import { useCertificateTemplate } from './certificate-template-context'

export function CompletionCriteriaSection() {
    const t = useTranslations('dashboard.teacher.manageCourse.certificates.templates')
    const { formData, setFormData } = useCertificateTemplate()

    return (
        <div className="space-y-5">
            <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-tint flex items-center justify-center">
                    <IconChecklist className="h-4 w-4 text-brand-text" />
                </div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                    {t('completionCriteria')}
                </h2>
            </div>

            <div className="space-y-5 pl-[42px]">
                {/* Quick Real-Time Restriction Presets */}
                <div className="space-y-2">
                    <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Restriction Presets (Enforced in Real Time)
                    </Label>
                    <div className="flex flex-wrap gap-2">
                        {[
                            { label: 'Strict (100% + 70% Exam)', pct: 100, score: 70, allExams: true },
                            { label: 'Standard (80% + 60% Exam)', pct: 80, score: 60, allExams: true },
                            { label: 'Completion Only (100%)', pct: 100, score: 0, allExams: false },
                        ].map((preset) => {
                            const active =
                                formData.min_lesson_completion_pct === preset.pct &&
                                formData.min_exam_pass_score === preset.score &&
                                formData.requires_all_exams === preset.allExams
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() =>
                                        setFormData((prev) => ({
                                            ...prev,
                                            min_lesson_completion_pct: preset.pct,
                                            min_exam_pass_score: preset.score,
                                            requires_all_exams: preset.allExams,
                                        }))
                                    }
                                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                                        active
                                            ? 'border-primary bg-primary/10 text-primary'
                                            : 'border-border bg-background text-muted-foreground hover:bg-muted/50'
                                    }`}
                                >
                                    {preset.label}
                                </button>
                            )
                        })}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Active rule: Students must complete <strong className="text-foreground">{formData.min_lesson_completion_pct}%</strong> of lessons
                        {formData.min_exam_pass_score > 0
                            ? <> and score at least <strong className="text-foreground">{formData.min_exam_pass_score}%</strong> on {formData.requires_all_exams ? 'all exams' : 'the exam average'}</>
                            : ' (no minimum exam score required)'}{' '}
                        before a certificate can be issued.
                    </p>
                </div>

                {/* Min lesson completion */}
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <Label className="text-sm font-medium">{t('minLessonCompletion')}</Label>
                        <span className="text-sm font-mono font-medium tabular-nums text-brand-text">
                            {formData.min_lesson_completion_pct}%
                        </span>
                    </div>
                    <Slider
                        value={[formData.min_lesson_completion_pct]}
                        onValueChange={(v) => setFormData(prev => ({ ...prev, min_lesson_completion_pct: Array.isArray(v) ? v[0] : v }))}
                        min={0}
                        max={100}
                        step={5}
                    />
                    <p className="text-xs text-muted-foreground">{t('minLessonCompletionHint')}</p>
                </div>

                {/* Min exam pass score */}
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <Label className="text-sm font-medium">{t('minExamPassScore')}</Label>
                        <span className="text-sm font-mono font-medium tabular-nums text-brand-text">
                            {formData.min_exam_pass_score}%
                        </span>
                    </div>
                    <Slider
                        value={[formData.min_exam_pass_score]}
                        onValueChange={(v) => setFormData(prev => ({ ...prev, min_exam_pass_score: Array.isArray(v) ? v[0] : v }))}
                        min={0}
                        max={100}
                        step={5}
                    />
                    <p className="text-xs text-muted-foreground">{t('minExamPassScoreHint')}</p>
                </div>

                {/* Requires all exams */}
                <div className="flex items-center justify-between p-4 rounded-xl border bg-muted/20">
                    <div className="space-y-0.5">
                        <Label className="text-sm font-medium">{t('requiresAllExams')}</Label>
                        <p className="text-xs text-muted-foreground">{t('requiresAllExamsHint')}</p>
                    </div>
                    <Switch
                        checked={formData.requires_all_exams}
                        onCheckedChange={checked => setFormData(prev => ({ ...prev, requires_all_exams: checked }))}
                    />
                </div>
            </div>
        </div>
    )
}
