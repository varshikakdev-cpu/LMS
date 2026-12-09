'use client'

import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { IconPalette, IconQrcode } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { CERTIFICATE_TEMPLATE_STYLES, normalizeTemplateStyle } from '@/lib/certificates/default-design'
import { useCertificateTemplate, COLOR_PRESETS } from './certificate-template-context'
import { UpgradeNudge } from '@/components/shared/upgrade-nudge'

export function DesignSection() {
    const t = useTranslations('dashboard.teacher.manageCourse.certificates.templates')
    const { formData, updateDesignSetting, applyPreset, certificateTier } = useCertificateTemplate()

    // Basic certificates (Free, #662) always use the platform design; the save
    // action refuses custom colours/QR below the custom tier.
    if (certificateTier !== 'custom') {
        return (
            <div className="space-y-5" data-testid="certificate-design-locked">
                <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-brand-tint flex items-center justify-center">
                        <IconPalette className="h-4 w-4 text-brand-text" />
                    </div>
                    <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                        {t('design')}
                    </h2>
                </div>
                <div className="pl-[42px]">
                    <UpgradeNudge feature="certificates" hint="certificatesBasic" compact />
                </div>
            </div>
        )
    }

    return (
        <div className="space-y-5">
            <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-tint flex items-center justify-center">
                    <IconPalette className="h-4 w-4 text-brand-text" />
                </div>
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                    {t('design')}
                </h2>
            </div>

            <div className="space-y-6 pl-[42px]">
                {/* Certificate layout templates */}
                <div className="space-y-2.5">
                    <Label className="text-sm font-medium">Template Layout</Label>
                    <div className="grid gap-3 sm:grid-cols-3">
                        {CERTIFICATE_TEMPLATE_STYLES.map((tpl) => {
                            const activeStyle = normalizeTemplateStyle(formData.design_settings.template_style)
                            const isSelected = activeStyle === tpl.id
                            return (
                                <button
                                    key={tpl.id}
                                    type="button"
                                    onClick={() => updateDesignSetting('template_style', tpl.id)}
                                    data-testid={`certificate-template-style-${tpl.id}`}
                                    className={cn(
                                        'flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-all',
                                        'outline-none focus-visible:ring-2 focus-visible:ring-primary',
                                        isSelected
                                            ? 'border-primary bg-primary/5 shadow-sm ring-1 ring-primary'
                                            : 'hover:border-muted-foreground/30 hover:bg-muted/40'
                                    )}
                                >
                                    {/* Mini visual layout preview */}
                                    <div className="relative h-14 w-full overflow-hidden rounded-md border bg-[#fffef9] p-1.5">
                                        {tpl.id === 'classic' && (
                                            <>
                                                <div
                                                    className="h-1.5 w-full rounded-xs"
                                                    style={{ backgroundColor: formData.design_settings.primary_color }}
                                                />
                                                <div className="mt-1.5 h-full rounded-xs border border-dashed border-muted-foreground/30 p-1">
                                                    <div className="mx-auto mt-1 h-1.5 w-10 rounded-full bg-muted-foreground/30" />
                                                    <div className="mx-auto mt-1 h-1 w-14 rounded-full bg-muted-foreground/20" />
                                                </div>
                                            </>
                                        )}
                                        {tpl.id === 'modern' && (
                                            <div className="flex h-full gap-1.5">
                                                <div
                                                    className="h-full w-2 rounded-xs"
                                                    style={{ backgroundColor: formData.design_settings.primary_color }}
                                                />
                                                <div className="flex-1 space-y-1.5 py-1">
                                                    <div className="h-1.5 w-12 rounded-full bg-muted-foreground/35" />
                                                    <div className="h-1 w-16 rounded-full bg-muted-foreground/20" />
                                                    <div className="h-1 w-10 rounded-full bg-muted-foreground/20" />
                                                </div>
                                            </div>
                                        )}
                                        {tpl.id === 'royal' && (
                                            <div className="flex h-full flex-col justify-between rounded-xs border-2 border-amber-500/50 p-1">
                                                <div
                                                    className="h-3 w-full rounded-xs"
                                                    style={{ backgroundColor: formData.design_settings.secondary_color }}
                                                />
                                                <div className="mx-auto h-1.5 w-12 rounded-full bg-amber-600/40" />
                                                <div className="mx-auto h-1 w-8 rounded-full bg-muted-foreground/25" />
                                            </div>
                                        )}
                                    </div>
                                    <div>
                                        <p className="text-xs font-semibold text-foreground">{tpl.label}</p>
                                        <p className="text-[11px] leading-snug text-muted-foreground">{tpl.description}</p>
                                    </div>
                                </button>
                            )
                        })}
                    </div>
                </div>

                {/* Color presets */}
                <div className="space-y-2.5">
                    <Label className="text-sm font-medium">{t('colorTheme')}</Label>
                    <div className="flex flex-wrap gap-2">
                        {COLOR_PRESETS.map((preset) => {
                            const isActive =
                                formData.design_settings.primary_color === preset.primary &&
                                formData.design_settings.secondary_color === preset.secondary
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => applyPreset(preset)}
                                    className={cn(
                                        'flex items-center gap-2 px-3 py-2 rounded-lg border transition-all text-xs font-medium',
                                        'outline-none focus-visible:ring-2 focus-visible:ring-primary',
                                        isActive
                                            ? 'border-primary bg-primary/5 shadow-sm'
                                            : 'hover:border-muted-foreground/30 hover:bg-muted/50'
                                    )}
                                >
                                    {/* Swatch fills are the preset's own ink — the two colours the teacher is choosing between. */}
                                    <div className="flex -space-x-1">
                                        <div
                                            className="w-4 h-4 rounded-full border-2 border-card"
                                            style={{ backgroundColor: preset.primary }}
                                        />
                                        <div
                                            className="w-4 h-4 rounded-full border-2 border-card"
                                            style={{ backgroundColor: preset.secondary }}
                                        />
                                    </div>
                                    {preset.label}
                                </button>
                            )
                        })}
                    </div>
                </div>

                {/* Custom colors */}
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                        <Label className="text-sm font-medium">{t('primaryColor')}</Label>
                        <div className="flex items-center gap-3">
                            <Input
                                type="color"
                                value={formData.design_settings.primary_color}
                                onChange={e => updateDesignSetting('primary_color', e.target.value)}
                                className="h-10 w-16 p-1 cursor-pointer"
                            />
                            <code className="text-xs font-mono text-foreground bg-muted px-2 py-1 rounded">
                                {formData.design_settings.primary_color}
                            </code>
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label className="text-sm font-medium">{t('secondaryColor')}</Label>
                        <div className="flex items-center gap-3">
                            <Input
                                type="color"
                                value={formData.design_settings.secondary_color}
                                onChange={e => updateDesignSetting('secondary_color', e.target.value)}
                                className="h-10 w-16 p-1 cursor-pointer"
                            />
                            <code className="text-xs font-mono text-foreground bg-muted px-2 py-1 rounded">
                                {formData.design_settings.secondary_color}
                            </code>
                        </div>
                    </div>
                </div>

                {/* QR code toggle */}
                <div className="flex items-center justify-between p-4 rounded-xl border bg-muted/20">
                    <div className="flex items-center gap-3">
                        <IconQrcode className="h-5 w-5 text-muted-foreground" />
                        <div className="space-y-0.5">
                            <Label className="text-sm font-medium">{t('showQrCode')}</Label>
                            <p className="text-xs text-muted-foreground">
                                {t('qrCodeDescription')}
                            </p>
                        </div>
                    </div>
                    <Switch
                        checked={formData.design_settings.show_qr_code}
                        onCheckedChange={checked => updateDesignSetting('show_qr_code', checked)}
                    />
                </div>
            </div>
        </div>
    )
}
