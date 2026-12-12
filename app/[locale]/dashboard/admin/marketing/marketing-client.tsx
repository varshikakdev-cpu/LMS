'use client'

import { useMemo, useState, useTransition } from 'react'
import { toast } from 'sonner'
import {
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandLinkedin,
  IconBrandTelegram,
  IconBrandTwitter,
  IconBrandWhatsapp,
  IconBrandYoutube,
  IconCheck,
  IconCopy,
  IconLink,
  IconSparkles,
} from '@tabler/icons-react'
import { updateSettings } from '@/app/actions/admin/settings'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

export interface MarketingSettingsValues {
  instagram: string
  facebook: string
  whatsapp: string
  whatsappMessage: string
  whatsappFab: boolean
  youtube: string
  linkedin: string
  twitter: string
  telegram: string
  metaPixelId: string
  gaMeasurementId: string
  promoEnabled: boolean
  promoText: string
  promoLink: string
}

export function MarketingClient({
  initialValues,
  orgOrigin,
}: {
  initialValues: MarketingSettingsValues
  orgOrigin: string
}) {
  const [values, setValues] = useState<MarketingSettingsValues>(initialValues)
  const [isPending, startTransition] = useTransition()

  // Campaign UTM Link Builder state
  const [utmTarget, setUtmTarget] = useState('/en/courses')
  const [utmSource, setUtmSource] = useState('instagram')
  const [utmCampaign, setUtmCampaign] = useState('launch')
  const [copied, setCopied] = useState(false)

  const generatedUtmUrl = useMemo(() => {
    const cleanSource = utmSource.trim().toLowerCase().replace(/\s+/g, '_') || 'social'
    const cleanCampaign = utmCampaign.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'campaign'
    return `${orgOrigin}${utmTarget}?utm_source=${encodeURIComponent(cleanSource)}&utm_medium=social&utm_campaign=${encodeURIComponent(cleanCampaign)}`
  }, [orgOrigin, utmTarget, utmSource, utmCampaign])

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const res = await updateSettings({
        marketing_instagram: { value: values.instagram.trim() },
        marketing_facebook: { value: values.facebook.trim() },
        marketing_whatsapp: { value: values.whatsapp.trim() },
        marketing_whatsapp_message: { value: values.whatsappMessage.trim() },
        marketing_whatsapp_fab: { enabled: values.whatsappFab },
        marketing_youtube: { value: values.youtube.trim() },
        marketing_linkedin: { value: values.linkedin.trim() },
        marketing_twitter: { value: values.twitter.trim() },
        marketing_telegram: { value: values.telegram.trim() },
        marketing_meta_pixel_id: { value: values.metaPixelId.trim() },
        marketing_ga_measurement_id: { value: values.gaMeasurementId.trim() },
        marketing_promo_enabled: { enabled: values.promoEnabled },
        marketing_promo_text: { value: values.promoText.trim() },
        marketing_promo_link: { value: values.promoLink.trim() },
      })

      if (!res.success) {
        toast.error(res.error || 'Failed to save marketing settings')
        return
      }
      toast.success('Marketing & social links saved')
    })
  }

  const handleCopyUtm = async () => {
    try {
      await navigator.clipboard.writeText(generatedUtmUrl)
      setCopied(true)
      toast.success('Campaign link copied')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Could not copy link')
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Social Channels */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <IconSparkles className="h-5 w-5 text-primary" />
              Social Media Profiles
            </CardTitle>
            <CardDescription>
              Links added here automatically appear in your organization&apos;s public website footer.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="mkt-instagram" className="flex items-center gap-2">
                <IconBrandInstagram className="h-4 w-4 text-pink-500" />
                Instagram URL
              </Label>
              <Input
                id="mkt-instagram"
                value={values.instagram}
                onChange={(e) => setValues((p) => ({ ...p, instagram: e.target.value }))}
                placeholder="https://instagram.com/youracademy"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mkt-facebook" className="flex items-center gap-2">
                <IconBrandFacebook className="h-4 w-4 text-blue-600" />
                Facebook Page URL
              </Label>
              <Input
                id="mkt-facebook"
                value={values.facebook}
                onChange={(e) => setValues((p) => ({ ...p, facebook: e.target.value }))}
                placeholder="https://facebook.com/youracademy"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mkt-youtube" className="flex items-center gap-2">
                <IconBrandYoutube className="h-4 w-4 text-red-600" />
                YouTube Channel URL
              </Label>
              <Input
                id="mkt-youtube"
                value={values.youtube}
                onChange={(e) => setValues((p) => ({ ...p, youtube: e.target.value }))}
                placeholder="https://youtube.com/@youracademy"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mkt-linkedin" className="flex items-center gap-2">
                  <IconBrandLinkedin className="h-4 w-4 text-sky-600" />
                  LinkedIn URL
                </Label>
                <Input
                  id="mkt-linkedin"
                  value={values.linkedin}
                  onChange={(e) => setValues((p) => ({ ...p, linkedin: e.target.value }))}
                  placeholder="https://linkedin.com/company/..."
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mkt-twitter" className="flex items-center gap-2">
                  <IconBrandTwitter className="h-4 w-4" />
                  X (Twitter) URL
                </Label>
                <Input
                  id="mkt-twitter"
                  value={values.twitter}
                  onChange={(e) => setValues((p) => ({ ...p, twitter: e.target.value }))}
                  placeholder="https://x.com/youracademy"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="mkt-telegram" className="flex items-center gap-2">
                <IconBrandTelegram className="h-4 w-4 text-sky-500" />
                Telegram Channel / Group URL
              </Label>
              <Input
                id="mkt-telegram"
                value={values.telegram}
                onChange={(e) => setValues((p) => ({ ...p, telegram: e.target.value }))}
                placeholder="https://t.me/youracademy"
              />
            </div>
          </CardContent>
        </Card>

        {/* WhatsApp + Pixels */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <IconBrandWhatsapp className="h-5 w-5 text-emerald-500" />
                WhatsApp Lead & Support Chat
              </CardTitle>
              <CardDescription>
                Let prospective students message you directly on WhatsApp from your public pages.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="mkt-whatsapp">WhatsApp Number or Channel Link</Label>
                <Input
                  id="mkt-whatsapp"
                  value={values.whatsapp}
                  onChange={(e) => setValues((p) => ({ ...p, whatsapp: e.target.value }))}
                  placeholder="+919876543210 or https://wa.me/919876543210"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mkt-wa-msg">Default Greeting Message</Label>
                <Input
                  id="mkt-wa-msg"
                  value={values.whatsappMessage}
                  onChange={(e) => setValues((p) => ({ ...p, whatsappMessage: e.target.value }))}
                  placeholder="Hi! I would like to know more about your courses."
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3.5">
                <div className="space-y-0.5">
                  <Label htmlFor="mkt-wa-fab">Show Floating WhatsApp Button</Label>
                  <p className="text-xs text-muted-foreground">
                    Displays a WhatsApp chat button in the bottom-right corner of public pages.
                  </p>
                </div>
                <Switch
                  id="mkt-wa-fab"
                  checked={values.whatsappFab}
                  onCheckedChange={(checked) => setValues((p) => ({ ...p, whatsappFab: checked }))}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Ad Tracking & Analytics Pixels</CardTitle>
              <CardDescription>
                Save your Meta (Facebook/Instagram) Pixel and Google Analytics Measurement ID for ad attribution.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mkt-meta-pixel">Meta Pixel ID</Label>
                <Input
                  id="mkt-meta-pixel"
                  value={values.metaPixelId}
                  onChange={(e) => setValues((p) => ({ ...p, metaPixelId: e.target.value }))}
                  placeholder="123456789012345"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mkt-ga4">Google Analytics (GA4) ID</Label>
                <Input
                  id="mkt-ga4"
                  value={values.gaMeasurementId}
                  onChange={(e) => setValues((p) => ({ ...p, gaMeasurementId: e.target.value }))}
                  placeholder="G-XXXXXXXXXX"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Top Announcement / Promo Banner</CardTitle>
              <CardDescription>
                Highlight a launch offer, coupon code, or live webinar at the top of your public site.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border p-3.5">
                <div className="space-y-0.5">
                  <Label htmlFor="mkt-promo-enabled">Show Promo Banner</Label>
                  <p className="text-xs text-muted-foreground">
                    Displays an announcement bar above your public navigation.
                  </p>
                </div>
                <Switch
                  id="mkt-promo-enabled"
                  checked={values.promoEnabled}
                  onCheckedChange={(checked) => setValues((p) => ({ ...p, promoEnabled: checked }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mkt-promo-text">Announcement Text</Label>
                <Input
                  id="mkt-promo-text"
                  value={values.promoText}
                  onChange={(e) => setValues((p) => ({ ...p, promoText: e.target.value }))}
                  placeholder="Launch Offer: 20% off all courses this week!"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mkt-promo-link">Optional Click URL</Label>
                <Input
                  id="mkt-promo-link"
                  value={values.promoLink}
                  onChange={(e) => setValues((p) => ({ ...p, promoLink: e.target.value }))}
                  placeholder="/en/courses or https://..."
                />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Campaign UTM Link Generator */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <IconLink className="h-5 w-5 text-primary" />
            Social Campaign Link Builder (UTM)
          </CardTitle>
          <CardDescription>
            Create tracked links for Instagram Bio, Facebook Ads, WhatsApp Broadcasts, or YouTube descriptions.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Destination Page</Label>
              <Select value={utmTarget} onValueChange={(v) => v && setUtmTarget(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="/en">Organization Home</SelectItem>
                  <SelectItem value="/en/courses">Course Catalog</SelectItem>
                  <SelectItem value="/en/pricing">Pricing & Plans</SelectItem>
                  <SelectItem value="/en/auth/sign-up">Student Sign Up</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Channel Source</Label>
              <Select value={utmSource} onValueChange={(v) => v && setUtmSource(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="instagram">Instagram</SelectItem>
                  <SelectItem value="facebook">Facebook</SelectItem>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="youtube">YouTube</SelectItem>
                  <SelectItem value="linkedin">LinkedIn</SelectItem>
                  <SelectItem value="telegram">Telegram</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="utm-campaign">Campaign Name</Label>
              <Input
                id="utm-campaign"
                value={utmCampaign}
                onChange={(e) => setUtmCampaign(e.target.value)}
                placeholder="summer-batch"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input readOnly value={generatedUtmUrl} className="font-mono text-xs" />
            <Button type="button" variant="outline" onClick={handleCopyUtm} className="shrink-0 gap-2">
              {copied ? <IconCheck className="h-4 w-4 text-emerald-500" /> : <IconCopy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy Link'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Saving...' : 'Save Marketing Settings'}
        </Button>
      </div>
    </form>
  )
}
