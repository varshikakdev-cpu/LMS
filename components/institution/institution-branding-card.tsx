'use client'

import React, { useState } from 'react'
import { Palette, Eye, RotateCcw, Check, Loader2, Sparkles } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import {
  isValidHexColor,
  isSafeAssetUrl,
  ALLOWED_FONT_FAMILIES,
} from '@/lib/institution/branding-sanitizer'
import type { InstitutionBranding } from '@/lib/institution/types'

interface InstitutionBrandingCardProps {
  initialBranding: InstitutionBranding
  onSave?: (branding: InstitutionBranding) => Promise<void>
  className?: string
}

export function InstitutionBrandingCard({
  initialBranding,
  onSave,
  className,
}: InstitutionBrandingCardProps) {
  const [primaryColor, setPrimaryColor] = useState(initialBranding.brandPrimary || '#2563eb')
  const [secondaryColor, setSecondaryColor] = useState(initialBranding.brandSecondary || '#7c3aed')
  const [logoUrl, setLogoUrl] = useState(initialBranding.logoUrl || '')
  const [fontFamily, setFontFamily] = useState(initialBranding.brandFont || 'Inter')
  const [isSaving, setIsSaving] = useState(false)

  // Validation
  const isPrimaryValid = isValidHexColor(primaryColor)
  const isSecondaryValid = isValidHexColor(secondaryColor)
  const isLogoValid = !logoUrl || isSafeAssetUrl(logoUrl)
  const canSave = isPrimaryValid && isSecondaryValid && isLogoValid && !isSaving

  async function handleSave() {
    if (!canSave) return
    setIsSaving(true)
    try {
      const res = await fetch('/api/institution/branding', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandPrimary: primaryColor,
          brandSecondary: secondaryColor,
          logoUrl: logoUrl.trim() || null,
          brandFont: fontFamily,
        }),
      })

      if (!res.ok) {
        const errorData = await res.json()
        throw new Error(errorData.error || 'Failed to update branding')
      }

      toast.success('Institutional branding updated successfully')
      if (onSave) {
        await onSave({
          name: initialBranding.name,
          logoUrl: logoUrl.trim() || null,
          brandPrimary: primaryColor,
          brandSecondary: secondaryColor,
          brandFont: fontFamily,
          description: initialBranding.description,
        })
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error updating branding')
    } finally {
      setIsSaving(false)
    }
  }

  function handleReset() {
    setPrimaryColor(initialBranding.brandPrimary || '#2563eb')
    setSecondaryColor(initialBranding.brandSecondary || '#7c3aed')
    setLogoUrl(initialBranding.logoUrl || '')
    setFontFamily(initialBranding.brandFont || 'Inter')
  }

  return (
    <div className={`grid grid-cols-1 md:grid-cols-2 gap-6 ${className || ''}`} data-testid="institution-branding-card">
      {/* Controls Column */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Palette className="h-4 w-4 text-primary" />
            Institutional Theme & Identity
          </CardTitle>
          <CardDescription className="text-xs">
            Configure primary palette, brand typography, and verified emblem.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Primary Color */}
          <div className="space-y-1.5">
            <Label htmlFor="primary-color" className="text-xs font-medium">
              Primary Brand Color (Hex)
            </Label>
            <div className="flex gap-2 items-center">
              <input
                type="color"
                value={isPrimaryValid ? primaryColor : '#2563eb'}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-9 w-10 cursor-pointer rounded border p-0.5 bg-background"
                aria-label="Pick primary color"
              />
              <Input
                id="primary-color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                placeholder="#2563eb"
                className={`text-xs font-mono ${!isPrimaryValid ? 'border-destructive focus-visible:ring-destructive' : ''}`}
                maxLength={7}
              />
            </div>
            {!isPrimaryValid && (
              <p className="text-xs text-destructive">Must be a valid 6-char hex color (e.g. #2563eb)</p>
            )}
          </div>

          {/* Secondary Color */}
          <div className="space-y-1.5">
            <Label htmlFor="secondary-color" className="text-xs font-medium">
              Secondary Accent Color (Hex)
            </Label>
            <div className="flex gap-2 items-center">
              <input
                type="color"
                value={isSecondaryValid ? secondaryColor : '#7c3aed'}
                onChange={(e) => setSecondaryColor(e.target.value)}
                className="h-9 w-10 cursor-pointer rounded border p-0.5 bg-background"
                aria-label="Pick secondary color"
              />
              <Input
                id="secondary-color"
                value={secondaryColor}
                onChange={(e) => setSecondaryColor(e.target.value)}
                placeholder="#7c3aed"
                className={`text-xs font-mono ${!isSecondaryValid ? 'border-destructive focus-visible:ring-destructive' : ''}`}
                maxLength={7}
              />
            </div>
            {!isSecondaryValid && (
              <p className="text-xs text-destructive">Must be a valid 6-char hex color (e.g. #7c3aed)</p>
            )}
          </div>

          {/* Logo URL */}
          <div className="space-y-1.5">
            <Label htmlFor="logo-url" className="text-xs font-medium">
              Approved Emblem / Logo URL
            </Label>
            <Input
              id="logo-url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://example.com/logo.png"
              className={`text-xs ${!isLogoValid ? 'border-destructive focus-visible:ring-destructive' : ''}`}
            />
            {!isLogoValid && (
              <p className="text-xs text-destructive">Must be a secure https or http URL</p>
            )}
          </div>

          {/* Font Family */}
          <div className="space-y-1.5">
            <Label htmlFor="font-family" className="text-xs font-medium">
              Primary Brand Typography
            </Label>
            <select
              id="font-family"
              value={fontFamily}
              onChange={(e) => setFontFamily(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {ALLOWED_FONT_FAMILIES.map((font) => (
                <option key={font} value={font}>
                  {font}
                </option>
              ))}
            </select>
          </div>

          {/* Action Buttons */}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleReset}
              disabled={isSaving}
              className="text-xs"
            >
              <RotateCcw className="h-3 w-3 mr-1" />
              Reset
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={!canSave}
              className="text-xs"
            >
              {isSaving ? (
                <Loader2 className="h-3 w-3 mr-1 animate-spin" />
              ) : (
                <Check className="h-3 w-3 mr-1" />
              )}
              Save Branding
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Live Preview Column */}
      <Card className="flex flex-col">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Eye className="h-4 w-4 text-muted-foreground" />
            Live Institutional Preview
          </CardTitle>
          <CardDescription className="text-xs">
            Real-time preview of student and staff touchpoints.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex-1 flex flex-col justify-center">
          <div
            className="rounded-xl border p-5 shadow-sm bg-background transition-colors duration-200"
            style={{ fontFamily }}
          >
            {/* Mock Header */}
            <div className="flex items-center justify-between border-b pb-4 mb-4">
              <div className="flex items-center gap-3">
                {logoUrl && isLogoValid ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt="Emblem"
                    className="h-8 w-8 object-contain rounded"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none'
                    }}
                  />
                ) : (
                  <div
                    className="h-8 w-8 rounded flex items-center justify-center text-white font-bold text-xs"
                    style={{ backgroundColor: isPrimaryValid ? primaryColor : '#2563eb' }}
                  >
                    {initialBranding.name ? initialBranding.name.charAt(0) : 'M'}
                  </div>
                )}
                <div>
                  <h4 className="font-semibold text-sm leading-none">
                    {initialBranding.name || 'Enterprise Academy'}
                  </h4>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    Verified Institutional Portal
                  </p>
                </div>
              </div>
              <div
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: isSecondaryValid ? secondaryColor : '#7c3aed' }}
              />
            </div>

            {/* Mock Classroom Banner */}
            <div
              className="rounded-lg p-3 text-white mb-3 flex items-center justify-between"
              style={{
                background: `linear-gradient(135deg, ${isPrimaryValid ? primaryColor : '#2563eb'}, ${isSecondaryValid ? secondaryColor : '#7c3aed'})`,
              }}
            >
              <div>
                <p className="text-xs font-semibold flex items-center gap-1">
                  <Sparkles className="h-3 w-3" />
                  Curriculum Dashboard
                </p>
                <p className="text-[10px] opacity-90">Term 2026 Academic Cohort</p>
              </div>
              <button
                type="button"
                className="text-[10px] font-medium bg-white/20 hover:bg-white/30 px-2 py-1 rounded transition-colors"
              >
                Access
              </button>
            </div>

            {/* Mock Action Button */}
            <div className="flex justify-between items-center text-xs pt-1">
              <span className="text-muted-foreground text-[11px]">Primary Button State:</span>
              <button
                type="button"
                className="px-3 py-1.5 rounded-md text-white text-xs font-medium shadow-sm transition-opacity hover:opacity-95"
                style={{ backgroundColor: isPrimaryValid ? primaryColor : '#2563eb' }}
              >
                Enroll Learner
              </button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
