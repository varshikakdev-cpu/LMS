'use client'

import { useId, useState } from 'react'
import type { ComponentConfig } from '@measured/puck'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { trackMarketingEvent } from '@/lib/marketing/pixel-events'
import { type SectionSpacingProps, sectionSpacingFields, sectionSpacingDefaults, sectionOuterProps, sectionInnerProps } from '../../utils/section-spacing'

export type ContactFormProps = {
  title: string
  subtitle: string
  email: string
  showPhone: boolean
  showMessage: boolean
} & SectionSpacingProps

const inputClasses = 'w-full rounded-input border border-border bg-background px-4 py-3 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-[0.9375rem] transition-colors motion-reduce:transition-none duration-200'

export const ContactForm: ComponentConfig<ContactFormProps> = {
  label: 'Contact Form',
  fields: {
    title: { type: 'text', label: 'Title' },
    subtitle: { type: 'textarea', label: 'Subtitle' },
    email: { type: 'text', label: 'Contact Email' },
    showPhone: {
      type: 'radio',
      label: 'Show Phone Field',
      options: [{ label: 'Yes', value: true }, { label: 'No', value: false }],
    },
    showMessage: {
      type: 'radio',
      label: 'Show Message Field',
      options: [{ label: 'Yes', value: true }, { label: 'No', value: false }],
    },
    ...sectionSpacingFields,
  },
  defaultProps: {
    ...sectionSpacingDefaults,
    title: 'Contact Us',
    subtitle: 'Have a question? We would love to hear from you.',
    email: 'hello@school.com',
    showPhone: false,
    showMessage: true,
  },
  render: function ContactFormView({ paddingY, paddingX, maxWidth, marginY, tone, align, anchorId, hideOn, title, subtitle, showPhone, showMessage }) {
    const id = useId()
    const t = useTranslations('puck.render')
    const [fullName, setFullName] = useState('')
    const [contactEmail, setContactEmail] = useState('')
    const [phone, setPhone] = useState('')
    const [notes, setNotes] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [status, setStatus] = useState<'idle' | 'sent' | 'error'>('idle')
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const spacing = { paddingY, paddingX, maxWidth, marginY, tone, align, anchorId, hideOn }

    async function handleSubmit(e: React.FormEvent) {
      e.preventDefault()
      if (!fullName.trim() || !contactEmail.trim() || submitting) return
      setSubmitting(true)
      setStatus('idle')
      setErrorMsg(null)
      try {
        const res = await fetch('/api/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: fullName.trim(),
            email: contactEmail.trim(),
            phone: phone.trim() || undefined,
            notes: notes.trim() || undefined,
            source: 'landing_page',
          }),
        })
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) {
          setStatus('error')
          setErrorMsg(data.error || 'Could not send enquiry.')
          return
        }
        setStatus('sent')
        trackMarketingEvent('Lead', { content_name: title || 'Puck Contact Form' })
        setFullName('')
        setContactEmail('')
        setPhone('')
        setNotes('')
      } catch {
        setStatus('error')
        setErrorMsg('Network error. Please try again.')
      } finally {
        setSubmitting(false)
      }
    }

    return (
      <div {...sectionOuterProps(spacing)}>
        <div {...sectionInnerProps(spacing)}>
          <div className="max-w-[640px] mx-auto">
            {title && (
              <h2 className="text-3xl font-bold text-center text-foreground mb-3">{title}</h2>
            )}
            {subtitle && (
              <p className="text-center text-muted-foreground mb-8">{subtitle}</p>
            )}
            <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
              {status === 'sent' && (
                <p className="rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success" role="status">
                  Thank you! Your enquiry has been sent to our admissions team.
                </p>
              )}
              {status === 'error' && errorMsg && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
                  {errorMsg}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${id}-name`} className="sr-only">{t('name')}</label>
                  <input id={`${id}-name`} name="name" autoComplete="name" required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClasses} placeholder={t('name')} type="text" />
                </div>
                <div>
                  <label htmlFor={`${id}-email`} className="sr-only">{t('email')}</label>
                  <input id={`${id}-email`} name="email" autoComplete="email" required value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} spellCheck={false} className={inputClasses} placeholder={t('email')} type="email" />
                </div>
              </div>
              {showPhone && (
                <div>
                  <label htmlFor={`${id}-phone`} className="sr-only">{t('phone')}</label>
                  <input id={`${id}-phone`} name="phone" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClasses} placeholder={t('phone')} type="tel" />
                </div>
              )}
              {showMessage && (
                <div>
                  <label htmlFor={`${id}-message`} className="sr-only">{t('message')}</label>
                  <textarea
                    id={`${id}-message`} name="message"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className={`${inputClasses} min-h-[120px] resize-y`}
                    placeholder={t('message')}
                  />
                </div>
              )}
              <Button
                type="submit"
                size="lg"
                disabled={submitting}
                className="h-11 text-base font-semibold"
              >
                {submitting ? 'Sending...' : t('sendMessage')}
              </Button>
            </form>
          </div>
        </div>
      </div>
    )
  },
}
