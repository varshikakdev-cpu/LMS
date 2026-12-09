import type { Metadata } from 'next'
import Link from 'next/link'
import {
  ArrowRight,
  Award,
  BarChart3,
  Bot,
  CreditCard,
  Globe,
  Layers,
  Mic,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  Video,
} from 'lucide-react'
import { APP_NAME } from '@/lib/app-name'
import { buildPageMetadata } from '@/lib/seo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params
  return buildPageMetadata({
    title: `Features | ${APP_NAME}`,
    description: `Explore multi-tenant academies, BYOK AI, interactive courses, global payments, and verifiable certificates on ${APP_NAME}.`,
    path: '/features',
    locale,
  })
}

const FEATURE_GROUPS = [
  {
    category: 'AI & Automation',
    items: [
      {
        icon: Bot,
        title: 'BYOK AI Across 9 Providers',
        description: 'Connect your own Google Gemini, Groq, OpenRouter, OpenAI, Anthropic, Mistral, DeepSeek, xAI, or AssemblyAI keys with AES-256-GCM encryption.',
      },
      {
        icon: Sparkles,
        title: 'AI Course & Lesson Architect',
        description: 'Generate structured course outlines, lessons, quiz questions, and starter templates in seconds—with streaming keepalive.',
      },
      {
        icon: Mic,
        title: 'Voice-to-Text, Speaking Coach & Live Voice',
        description: 'Students practice speaking with Whisper transcription, AI pronunciation/rubric feedback, and real-time voice conversations.',
      },
    ],
  },
  {
    category: 'Course Delivery & Credentials',
    items: [
      {
        icon: Video,
        title: 'Rich Block & Video Lessons',
        description: 'Combine MDX content, YouTube/Vimeo embeds, direct video uploads, interactive checkpoint markers, and student lesson notes.',
      },
      {
        icon: Award,
        title: 'Verifiable Certificates & Open Badges',
        description: '3 selectable certificate layouts (Classic, Modern, Royal), live completion/exam restrictions, PDF downloads, and public QR verification.',
      },
      {
        icon: Trophy,
        title: 'Gamification, Challenges & Community',
        description: 'Keep learners engaged with XP, streaks, leaderboards, point stores, cohorts, community discussions, and online meetings.',
      },
    ],
  },
  {
    category: 'Multi-Tenant SaaS & Monetization',
    items: [
      {
        icon: Globe,
        title: 'Subdomains, Custom Domains & Theme Kits',
        description: 'Every organization gets its own branded subdomain, optional custom domain, 4 curated theme kits, and a visual Puck landing page builder.',
      },
      {
        icon: CreditCard,
        title: 'Multi-Rail Global Payments',
        description: 'Accept Stripe, Lemon Squeezy, PayPal, Binance Pay, or manual bank transfers with subscriptions, invoices, and automated payouts.',
      },
      {
        icon: Users,
        title: 'SaaS Showcase & Affiliate Referrals',
        description: 'Promote your own external SaaS tools inside your school, issue affiliate codes, and track conversions via webhook.',
      },
    ],
  },
  {
    category: 'Analytics & Platform Control',
    items: [
      {
        icon: BarChart3,
        title: 'Real-Time Analytics & AI Usage',
        description: 'Track student progress, revenue trends, completion rates, and per-feature AI token spend across your organization.',
      },
      {
        icon: Layers,
        title: 'Role-Based Dashboards',
        description: 'Dedicated workspaces for Super Admins, Organization Admins, Teachers, and Students with strict row-level data isolation.',
      },
      {
        icon: ShieldCheck,
        title: 'API Tokens, Webhooks & SSO',
        description: 'Integrate external workflows with scoped API tokens, signed webhooks, MCP connectors, and enterprise SSO.',
      },
    ],
  },
] as const

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Hero */}
      <section className="relative pt-32 pb-16 px-4 sm:px-6 overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[400px] bg-primary/10 blur-[140px] rounded-full pointer-events-none -z-10" />
        <div className="mx-auto max-w-4xl text-center space-y-6">
          <Badge variant="secondary" className="bg-primary/15 text-primary border-primary/25 rounded-full px-4 py-1 text-xs font-semibold uppercase tracking-wide">
            Platform Capabilities
          </Badge>
          <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-foreground leading-[1.05]">
            Everything you need to run a modern academy
          </h1>
          <p className="text-lg sm:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            From AI-powered course creation and voice practice to multi-tenant branding, global payments, and verifiable certificates.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Button nativeButton={false} size="lg" className="h-12 px-8 rounded-xl font-semibold" render={<Link href="/create-school" />}>
              Create your organization
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Button nativeButton={false} size="lg" variant="outline" className="h-12 px-8 rounded-xl font-semibold" render={<Link href="/platform-pricing" />}>
              View pricing
            </Button>
          </div>
        </div>
      </section>

      {/* Feature Groups */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-12 space-y-16">
        {FEATURE_GROUPS.map((group) => (
          <div key={group.category} className="space-y-6">
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold tracking-tight text-foreground">{group.category}</h2>
              <div className="h-px flex-1 bg-border" />
            </div>
            <div className="grid gap-5 md:grid-cols-3">
              {group.items.map((item) => (
                <article
                  key={item.title}
                  className="rounded-2xl border border-border bg-card p-6 space-y-3 hover:border-primary/40 transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <item.icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-foreground">{item.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{item.description}</p>
                </article>
              ))}
            </div>
          </div>
        ))}
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-5xl px-4 sm:px-6 py-16">
        <div className="rounded-3xl bg-primary px-8 py-14 text-center text-primary-foreground space-y-5">
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            Ready to launch your organization?
          </h2>
          <p className="text-primary-foreground/85 max-w-xl mx-auto">
            Start free with no credit card required, or compare all plans to pick the right tier for your school.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Button
              nativeButton={false}
              size="lg"
              variant="secondary"
              className="h-12 px-8 rounded-xl font-semibold"
              render={<Link href="/create-school" />}
            >
              Start free
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <Button
              nativeButton={false}
              size="lg"
              variant="outline"
              className="h-12 px-8 rounded-xl font-semibold bg-transparent border-primary-foreground/30 text-primary-foreground hover:bg-primary-foreground/10"
              render={<Link href="/contact" />}
            >
              Contact sales
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
