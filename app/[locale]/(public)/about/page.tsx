import Link from "next/link";
import { getTranslations } from 'next-intl/server';
import { APP_NAME } from '@/lib/app-name';
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Rocket, Shield, Zap, Users, Gem, GraduationCap, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'seo' });
    return buildPageMetadata({ title: t('about.title'), description: t('about.description'), path: '/about', locale });
}

export default async function AboutPage() {
    const t = await getTranslations('about');

    return (
        <div className="min-h-screen bg-background text-foreground selection:bg-primary/30 overflow-hidden">
            {/* Subtle Background Glows */}
            <div className="absolute top-0 right-0 w-[800px] h-[600px] bg-primary/5 rounded-full blur-[120px] pointer-events-none -translate-y-1/2 translate-x-1/2" />
            <div className="absolute bottom-0 left-0 w-[600px] h-[600px] bg-primary/5 rounded-full blur-[120px] pointer-events-none translate-y-1/2 -translate-x-1/2" />

            <div className="relative z-10">
                {/* Hero Section */}
                <section className="container mx-auto max-w-6xl px-4 md:px-6 pt-32 pb-20">
                    <div className="flex flex-col items-center text-center space-y-8">
                        <Badge variant="secondary" className="bg-primary/15 text-primary border-primary/30 rounded-full px-4 py-1.5 text-xs font-semibold tracking-wide uppercase">
                            {t('missionTitle')}
                        </Badge>

                        <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-foreground max-w-4xl leading-tight">
                            {t('title')}
                        </h1>

                        <p className="text-xl text-muted-foreground max-w-2xl leading-relaxed">
                            {t('description', { appName: APP_NAME })}
                        </p>

                        <div className="flex flex-wrap gap-4 justify-center">
                            <Link href="/">
                                <Button size="lg" className="h-12 px-8 bg-primary hover:bg-primary/90 text-primary-foreground font-medium rounded-xl text-base transition-all">
                                    {t('visitHome')}
                                </Button>
                            </Link>
                            <Link href="/contact">
                                <Button size="lg" variant="outline" className="h-12 px-8 bg-card/60 border-border text-foreground hover:bg-muted rounded-xl text-base backdrop-blur-sm">
                                    {t('contact')}
                                </Button>
                            </Link>
                        </div>
                    </div>
                </section>

                {/* Stats Section */}
                <section className="container mx-auto max-w-6xl px-4 md:px-6 py-12">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {/* Statements the product actually backs, in place of the
                            invented "10k+ students / 150+ courses / 50+ instructors"
                            this section used to publish (#724). */}
                        {[
                            { label: t('facts.freePlan'), icon: Users, color: "text-primary" },
                            { label: t('facts.ownSubdomain'), icon: GraduationCap, color: "text-primary" },
                            { label: t('facts.openSource'), icon: Gem, color: "text-primary" },
                        ].map((fact, i) => (
                            <div key={i} className="p-8 bg-card/60 border border-border rounded-3xl hover:bg-card transition-colors group">
                                <fact.icon className={`w-8 h-8 ${fact.color} mb-4 group-hover:scale-110 transition-transform`} />
                                <div className="text-lg font-semibold leading-snug text-foreground">{fact.label}</div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* Values Section */}
                <section className="container mx-auto max-w-6xl px-4 md:px-6 py-24">
                    <div className="text-center mb-16 space-y-4">
                        <h2 className="text-3xl font-bold text-foreground">{t('values.title')}</h2>
                        <div className="h-1 w-20 bg-primary mx-auto rounded-full" />
                    </div>

                    <div className="grid md:grid-cols-3 gap-8">
                        {/* Innovation */}
                        <div className="space-y-4 p-8 bg-card/50 border border-border rounded-3xl">
                            <div className="w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center">
                                <Rocket className="w-6 h-6 text-primary" />
                            </div>
                            <h3 className="text-xl font-bold text-foreground">{t('values.innovation.title')}</h3>
                            <p className="text-muted-foreground leading-relaxed text-sm">
                                {t('values.innovation.desc')}
                            </p>
                        </div>

                        {/* Accessibility */}
                        <div className="space-y-4 p-8 bg-card/50 border border-border rounded-3xl">
                            <div className="w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center">
                                <Shield className="w-6 h-6 text-primary" />
                            </div>
                            <h3 className="text-xl font-bold text-foreground">{t('values.accessibility.title')}</h3>
                            <p className="text-muted-foreground leading-relaxed text-sm">
                                {t('values.accessibility.desc')}
                            </p>
                        </div>

                        {/* Quality */}
                        <div className="space-y-4 p-8 bg-card/50 border border-border rounded-3xl">
                            <div className="w-12 h-12 bg-primary/10 rounded-2xl flex items-center justify-center">
                                <Zap className="w-6 h-6 text-primary" />
                            </div>
                            <h3 className="text-xl font-bold text-foreground">{t('values.quality.title')}</h3>
                            <p className="text-muted-foreground leading-relaxed text-sm">
                                {t('values.quality.desc')}
                            </p>
                        </div>
                    </div>
                </section>

                {/* Features List Section */}
                <section className="container mx-auto max-w-5xl px-4 md:px-6 py-20 border-t border-border">
                    <div className="bg-card/40 rounded-[2.5rem] border border-border p-8 md:p-12 overflow-hidden relative">
                        {/* Decorative element */}
                        <div className="absolute top-0 right-0 p-12 opacity-10 pointer-events-none">
                            <GraduationCap size={200} className="text-primary" />
                        </div>

                        <div className="relative z-10 grid md:grid-cols-2 gap-12 items-center">
                            <div className="space-y-6">
                                <h3 className="text-2xl font-bold text-foreground">{t('whatWeBuild')}</h3>
                                <ul className="space-y-4">
                                    {[t('feature1'), t('feature2'), t('feature3')].map((feature, i) => (
                                        <li key={i} className="flex items-start gap-4">
                                            <div className="mt-1 w-5 h-5 bg-primary/20 rounded-full flex items-center justify-center flex-shrink-0">
                                                <div className="w-2 h-2 bg-primary rounded-full" />
                                            </div>
                                            <span className="text-muted-foreground">{feature}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                            <div className="bg-card/60 p-1 rounded-2xl border border-border shadow-2xl">
                                <div className="bg-background p-6 sm:p-8 rounded-xl space-y-4">
                                    <h4 className="text-sm font-bold text-primary uppercase tracking-tight">Platform Architecture</h4>
                                    <div className="grid grid-cols-1 gap-2.5 text-sm">
                                        {[
                                            { label: 'Multi-Tenant Subdomains & Custom Domains', badge: 'Isolated RLS' },
                                            { label: 'BYOK AI Tutor, Grading & Course Architect', badge: '9 Providers' },
                                            { label: 'Multi-Rail Payments & Affiliates', badge: 'Global' },
                                            { label: 'Open Badges 3.0 & QR Certificates', badge: 'Ed25519' },
                                        ].map((item) => (
                                            <div key={item.label} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5">
                                                <span className="font-medium text-foreground">{item.label}</span>
                                                <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                                                    {item.badge}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                {/* CTA Section */}
                <section className="container mx-auto max-w-6xl px-4 md:px-6 py-32 text-center">
                    <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/20 rounded-[3rem] p-12 md:p-24 relative overflow-hidden group">
                        <div className="absolute inset-0 bg-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-1000" />

                        <h2 className="text-4xl md:text-5xl font-bold mb-8 relative z-10 text-foreground">{t('cta.title')}</h2>
                        <Link href="/auth/sign-up" className="relative z-10">
                            <Button size="lg" className="h-14 px-10 bg-primary text-primary-foreground hover:bg-primary/90 font-bold rounded-2xl text-lg transition-transform hover:scale-105">
                                {t('cta.button')} <ArrowRight className="ml-2 w-5 h-5" />
                            </Button>
                        </Link>
                    </div>
                </section>
            </div>
        </div>
    );
}
