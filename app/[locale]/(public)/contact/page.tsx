import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { ArrowLeft, Mail, MessageSquare, Sparkles } from 'lucide-react'
import { APP_NAME } from '@/lib/app-name'
import { buildPageMetadata } from '@/lib/seo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ContactFormClient } from './contact-form-client'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  return buildPageMetadata({
    title: `Contact | ${APP_NAME}`,
    description: `Get in touch with the ${APP_NAME} team for sales, enterprise plans, or support.`,
    path: '/contact',
    locale,
  })
}

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>
}) {
  const { plan } = await searchParams
  const t = await getTranslations('about')

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="container mx-auto max-w-4xl px-4 md:px-6 pt-28 pb-20">
        <div className="mb-8">
          <Button
            nativeButton={false}
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground hover:text-foreground"
            render={<Link href="/" />}
          >
            <ArrowLeft className="h-4 w-4" />
            {t('visitHome')}
          </Button>
        </div>

        <div className="grid gap-10 md:grid-cols-[1fr_1.2fr] items-start">
          <div className="space-y-6">
            <Badge variant="secondary" className="bg-primary/15 text-primary border-primary/30 rounded-full px-3.5 py-1 text-xs font-semibold uppercase tracking-wide">
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              Contact {APP_NAME}
            </Badge>

            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
              Talk with our team
            </h1>

            <p className="text-muted-foreground leading-relaxed">
              Questions about Enterprise plans, custom domains, onboarding your academy, or technical support? Send us a message and we&apos;ll get back to you quickly.
            </p>

            <div className="space-y-3 pt-2">
              <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4">
                <Mail className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Direct Email</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    makt.in.help@gmail.com
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4">
                <MessageSquare className="h-5 w-5 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Explore Plans</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Compare Free, Starter, Pro, Business, and Enterprise tiers on{' '}
                    <Link href="/platform-pricing" className="font-semibold text-primary hover:underline">
                      Platform Pricing
                    </Link>.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <ContactFormClient initialTopic={plan ? `Inquiry about ${plan} plan` : ''} />
        </div>
      </div>
    </div>
  )
}
