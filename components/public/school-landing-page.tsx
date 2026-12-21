import { withSlug } from '@/lib/slug'
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ArrowRight, BookOpen, CheckCircle2, GraduationCap } from "lucide-react"
import { type Tenant } from "@/lib/supabase/tenant"
import { getLocale, getTranslations } from "next-intl/server"
import { LeadEnquiryForm } from "@/components/public/lead-enquiry-form"

interface Product {
  product_id: string
  name: string
  description: string | null
  price: number | null
  currency: string | null
  image: string | null
}

interface CourseItem {
  course_id: number
  title: string
  description: string | null
  thumbnail_url: string | null
}

interface Props {
  tenant: Tenant
  products: Product[]
  courses?: CourseItem[]
  locale?: string
}

export async function SchoolLandingPage({ tenant, products, courses = [], locale }: Props) {
  const [t, tCourses, activeLocale] = await Promise.all([
    getTranslations('schoolLanding'),
    getTranslations('themeKit.preview.school'),
    locale ? Promise.resolve(locale) : getLocale(),
  ])
  const lp = (path: string) => `/${activeLocale}${path}`
  const accentColor = 'var(--primary)'

  const catalogItems = products.length > 0
    ? products.map((product) => ({
        key: `product-${product.product_id}`,
        title: product.name,
        description: product.description,
        image: product.image,
        href: lp(`/products/${withSlug(product.product_id, product.name)}`),
        badge:
          product.price === 0 || product.price === null
            ? t('free')
            : `${product.currency?.toUpperCase() ?? 'USD'} $${parseFloat(String(product.price)).toFixed(2)}`,
      }))
    : courses.map((course) => ({
        key: `course-${course.course_id}`,
        title: course.title,
        description: course.description,
        image: course.thumbnail_url,
        href: lp(`/courses/${withSlug(course.course_id, course.title)}`),
        badge: tCourses('navCourses'),
      }))

  const featuredItem = catalogItems[0] ?? null

  return (
    <div className="flex flex-col min-h-screen bg-background overflow-hidden">
      {/* Subtle background glow matching --primary */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden -z-10" aria-hidden="true">
        <div
          className="absolute top-[-12%] right-[-8%] w-[640px] h-[640px] rounded-full blur-[140px]"
          style={{ backgroundColor: `color-mix(in oklch, ${accentColor} 8%, transparent)` }}
        />
      </div>

      {/* ── Split Hero ───────────────────────────────────────── */}
      <section className="relative pt-12 pb-12 lg:pt-20 lg:pb-16 border-b border-border/60" aria-label="School hero">
        <div className="container mx-auto max-w-6xl px-4 md:px-6 relative z-10">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center lg:gap-12">
            {/* Left column */}
            <div className="flex flex-col items-start space-y-5">
              <div className="flex items-center gap-3">
                <div
                  className="w-11 h-11 rounded-input flex items-center justify-center text-primary-foreground text-lg font-bold shadow-sm overflow-hidden shrink-0"
                  style={{ backgroundColor: accentColor }}
                >
                  {tenant.logo_url ? (
                    <img src={tenant.logo_url} alt={tenant.name} className="w-full h-full object-cover" />
                  ) : (
                    tenant.name[0]?.toUpperCase()
                  )}
                </div>
                <span className="text-sm font-semibold text-brand-text tracking-tight">
                  {tenant.name}
                </span>
              </div>

              <h1
                className="font-heading text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-foreground leading-[1.06]"
                style={{ textWrap: "balance" } as React.CSSProperties}
              >
                {tenant.name}
              </h1>

              <p className="text-lg text-muted-foreground max-w-[52ch] leading-relaxed">
                {t('tagline')}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  size="lg"
                  nativeButton={false}
                  className="h-12 px-7 rounded-button text-primary-foreground font-semibold text-base transition-all duration-200 active:scale-95 border-0"
                  style={{ backgroundColor: accentColor }}
                  render={<Link href={lp("/auth/sign-up?next=/join-school")} />}
                >
                  {t('join', { name: tenant.name })}
                  <ArrowRight className="ml-2 w-4 h-4" aria-hidden="true" />
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  nativeButton={false}
                  className="h-12 px-6 rounded-button text-base backdrop-blur-sm transition-all duration-200"
                  render={<Link href={lp("/courses")} />}
                >
                  {tCourses('navCta')}
                </Button>
                <Link
                  href={lp("/auth/login")}
                  className="px-2 text-sm font-semibold text-brand-text underline underline-offset-4 hover:opacity-80 transition-opacity"
                >
                  {t('alreadyMember')}
                </Link>
              </div>
            </div>

            {/* Right column: Featured showcase card matching Appearance preview */}
            <div className="overflow-hidden rounded-card border border-border bg-card text-card-foreground shadow-sm">
              <div className="flex flex-col gap-1.5 bg-primary px-6 pt-5 pb-4 text-primary-foreground">
                <span className="text-xs font-medium opacity-90">
                  {featuredItem ? featuredItem.badge : t('availableCourses')}
                </span>
                <span className="font-heading text-xl sm:text-2xl font-semibold tracking-tight leading-snug">
                  {featuredItem ? featuredItem.title : tenant.name}
                </span>
              </div>

              <div className="flex flex-col px-6 py-2">
                {featuredItem ? (
                  <>
                    {featuredItem.description && (
                      <p className="py-3 text-sm text-muted-foreground leading-relaxed border-b border-border line-clamp-3">
                        {featuredItem.description}
                      </p>
                    )}
                    {catalogItems.slice(0, 3).map((item, idx) => (
                      <Link
                        key={item.key}
                        href={item.href}
                        className="flex items-center gap-3.5 border-b border-border last:border-b-0 py-3 text-sm hover:text-brand-text transition-colors"
                      >
                        <span className="font-mono text-xs text-muted-foreground">0{idx + 1}</span>
                        <span className="min-w-0 flex-1 font-medium text-foreground truncate">{item.title}</span>
                        <span className="shrink-0 text-xs text-brand-text font-semibold">{item.badge}</span>
                      </Link>
                    ))}
                  </>
                ) : (
                  [
                    { num: '01', label: tCourses('outline1Kind'), title: tCourses('coursesHeading') },
                    { num: '02', label: tCourses('outline2Kind'), title: tCourses('outline2Title') },
                    { num: '03', label: tCourses('outline3Kind'), title: tCourses('footerCertificate') },
                  ].map((row) => (
                    <div key={row.num} className="flex items-center gap-3.5 border-b border-border last:border-b-0 py-3.5 text-sm">
                      <span className="font-mono text-xs text-muted-foreground">{row.num}</span>
                      <span className="min-w-0 flex-1 font-medium text-foreground">{row.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{row.label}</span>
                    </div>
                  ))
                )}
              </div>

              <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3.5 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
                  {tCourses('footerCertificate')}
                </span>
                <Link
                  href={featuredItem ? featuredItem.href : lp("/courses")}
                  className="font-semibold text-brand-text hover:underline"
                >
                  {tCourses('seeAll')}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Courses Grid ─────────────────────────────────────── */}
      <section className="py-12 lg:py-16 relative" aria-label="Available courses">
        <div className="container mx-auto max-w-6xl px-4 md:px-6">
          <div className="flex items-baseline justify-between gap-4 mb-8">
            <h2 className="font-heading text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
              {t('availableCourses')}
            </h2>
            <Link href={lp("/courses")} className="text-sm font-semibold text-brand-text hover:underline">
              {tCourses('seeAll')}
            </Link>
          </div>

          {catalogItems.length === 0 ? (
            <div className="rounded-card border border-dashed border-border bg-card/50 p-10 text-center">
              <BookOpen className="w-10 h-10 text-brand-text mx-auto mb-3 opacity-80" aria-hidden="true" />
              <p className="text-foreground font-semibold text-base">{t('coursesComingSoon')}</p>
              <p className="text-muted-foreground text-sm mt-1">{t('checkBackLater')}</p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {catalogItems.map((item, idx) => (
                <article
                  key={item.key}
                  className="bg-card border border-border rounded-card overflow-hidden hover:border-primary/30 transition-all duration-200 group flex flex-col"
                >
                  {item.image ? (
                    <div className="aspect-video overflow-hidden">
                      <img
                        src={item.image}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                  ) : (
                    <div className="flex h-20 items-end justify-between bg-brand-tint px-5 pb-3">
                      <span className="font-mono text-xs font-semibold text-brand-text">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <GraduationCap className="w-5 h-5 text-brand-text opacity-75" aria-hidden="true" />
                    </div>
                  )}

                  <div className="p-5 flex flex-col flex-1">
                    <h3 className="font-heading text-card-foreground font-semibold text-lg mb-1.5 line-clamp-2">
                      {item.title}
                    </h3>
                    {item.description && (
                      <p className="text-muted-foreground text-sm leading-relaxed mb-4 line-clamp-2 flex-1">
                        {item.description}
                      </p>
                    )}
                    <div className="flex items-center justify-between mt-auto pt-3.5 border-t border-border">
                      <span className="text-card-foreground font-semibold text-sm">
                        {item.badge}
                      </span>
                      <Link
                        href={item.href}
                        className="text-sm font-semibold flex items-center gap-1 text-brand-text transition-colors duration-200"
                      >
                        {t('view')} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ── Student Enquiry / Counselling Form ───────────────── */}
      <section className="py-8 lg:py-12" aria-label="Course enquiry">
        <div className="container mx-auto max-w-4xl px-4 md:px-6">
          <LeadEnquiryForm
            schoolName={tenant.name}
            courses={courses.map((c) => ({ courseId: c.course_id, title: c.title }))}
          />
        </div>
      </section>

      {/* ── Join CTA Strip ───────────────────────────────────── */}
      <section className="py-10 lg:py-14 relative overflow-hidden" aria-label="Join call to action">
        <div className="container mx-auto max-w-6xl px-4 md:px-6">
          <div className="rounded-card p-8 sm:p-12 text-center relative overflow-hidden bg-primary">
            <div
              className="absolute top-0 right-0 w-72 h-72 bg-primary-foreground/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2"
              aria-hidden="true"
            />
            <div className="relative z-10 max-w-2xl mx-auto space-y-5">
              <h2
                className="font-heading text-2xl sm:text-3xl font-bold text-primary-foreground tracking-tight"
                style={{ textWrap: "balance" } as React.CSSProperties}
              >
                {t('ctaTitle', { name: tenant.name })}
              </h2>
              <Button
                size="lg"
                nativeButton={false}
                className="h-12 px-8 rounded-button bg-primary-foreground hover:bg-primary-foreground/90 font-semibold text-base shadow-lg shadow-black/15 active:scale-95 transition-all duration-200 border-0"
                style={{ color: accentColor }}
                render={<Link href={lp("/auth/sign-up?next=/join-school")} />}
              >
                {t('ctaButton', { name: tenant.name })}
                <ArrowRight className="ml-2 w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
