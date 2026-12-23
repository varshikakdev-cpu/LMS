'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { trackMarketingEvent } from '@/lib/marketing/pixel-events'

export function LeadEnquiryForm({
  schoolName,
  courses,
}: {
  schoolName: string
  courses: Array<{ courseId: number; title: string }>
}) {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [courseId, setCourseId] = useState('')
  const [notes, setNotes] = useState('')
  const [marketingOptIn, setMarketingOptIn] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          phone: phone || undefined,
          courseId: courseId ? Number(courseId) : undefined,
          notes: notes || undefined,
          source: 'website',
          marketingOptIn,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        toast.error(data.error || 'Could not submit enquiry')
        return
      }
      setSubmitted(true)
      setFullName('')
      setEmail('')
      setPhone('')
      setCourseId('')
      setNotes('')
      setMarketingOptIn(false)
      trackMarketingEvent('Lead', { content_name: schoolName })
      toast.success('Enquiry submitted! Our admissions team will reach out soon.')
    } catch {
      toast.error('Failed to submit enquiry')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="text-xl">Request Admission &amp; Course Counselling</CardTitle>
        <CardDescription>
          Have questions about courses, fees, or upcoming batches at {schoolName}? Leave your details and our team will contact you.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {submitted ? (
          <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-foreground">
            Thank you! Your enquiry has been received by {schoolName}.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lead-name">Full Name</Label>
              <Input
                id="lead-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-email">Email</Label>
              <Input
                id="lead-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-phone">Phone / WhatsApp</Label>
              <Input
                id="lead-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-course">Course of Interest</Label>
              <select
                id="lead-course"
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                <option value="">General Enquiry</option>
                {courses.map((c) => (
                  <option key={c.courseId} value={c.courseId}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="lead-notes">Questions or Goals</Label>
              <Textarea
                id="lead-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tell us what you want to learn or ask about batch timings..."
                rows={2}
              />
            </div>
            <div className="sm:col-span-2 flex items-start gap-2">
              <input
                id="lead-marketing-optin"
                type="checkbox"
                checked={marketingOptIn}
                onChange={(e) => setMarketingOptIn(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-input"
              />
              <Label htmlFor="lead-marketing-optin" className="text-xs font-normal text-muted-foreground leading-relaxed">
                Send me course updates, batch announcements, and promotional offers from {schoolName} (optional; you can unsubscribe anytime).
              </Label>
            </div>
            <div className="sm:col-span-2 flex justify-end">
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Request Counselling'}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
