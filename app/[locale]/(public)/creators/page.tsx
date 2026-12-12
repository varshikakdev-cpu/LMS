import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { getTranslations } from 'next-intl/server';
import { APP_NAME } from '@/lib/app-name';
import {
    Sparkles,
    Trophy,
    Zap,
    FileText,
    ClipboardCheck,
    Code2,
    CreditCard,
    BarChart3,
    LayoutDashboard,
    ArrowRight,
    Check,
    X,
    Minus
} from "lucide-react";
import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: 'seo' });
    return buildPageMetadata({ title: t('creators.title'), description: t('creators.description'), path: '/creators', locale });
}

export default async function CreatorsPage() {
    const t = await getTranslations('creators');

    return (
        <div className="flex flex-col min-h-screen bg-background text-foreground overflow-hidden selection:bg-primary/30">
            {/* Background Glows */}
            <div className="fixed inset-0 pointer-events-none overflow-hidden -z-10">
                <div className="absolute top-[-10%] right-[-10%] w-[600px] h-[600px] bg-primary/10 rounded-full blur-[120px]" />
                <div className="absolute bottom-[20%] left-[-10%] w-[500px] h-[500px] bg-primary/5 rounded-full blur-[120px]" />
            </div>

            {/* Hero Section */}
            <section className="relative pt-32 pb-24 lg:pt-40 lg:pb-28">
                <div className="container mx-auto px-4 md:px-6 relative z-10">
                    <div className="flex flex-col items-center text-center max-w-4xl mx-auto space-y-8">
                        <Badge variant="secondary" className="bg-primary/15 text-primary border-primary/30 rounded-full px-4 py-1.5 text-xs font-semibold tracking-wide uppercase flex items-center gap-2 w-fit">
                            <Sparkles className="w-3.5 h-3.5 fill-current" />
                            {t('badge')}
                        </Badge>

                        <h1 className="text-5xl lg:text-7xl font-bold tracking-tight leading-[1.1] text-foreground">
                            {t('heroTitle')}
                        </h1>

                        <p className="text-xl text-muted-foreground max-w-2xl leading-relaxed font-medium">
                            {t('heroSubtitle')}
                        </p>

                        <div className="flex flex-wrap gap-4 justify-center">
                            <Button
                                nativeButton={false}
                                size="lg"
                                className="h-14 px-10 font-bold rounded-xl text-lg transition-all active:scale-95"
                                render={<Link href="/create-school" />}
                            >
                                {t('ctaHero')}
                                <ArrowRight className="ml-2 w-5 h-5" />
                            </Button>
                            <Button
                                nativeButton={false}
                                size="lg"
                                variant="outline"
                                className="h-14 px-10 rounded-xl text-lg transition-all"
                                render={<a href="#features" />}
                            >
                                {t('ctaSecondary')}
                            </Button>
                        </div>

                        {/* Social Proof */}
                        <div className="pt-8 border-t border-border w-full flex flex-col md:flex-row items-center justify-center gap-8 text-sm text-muted-foreground">
                            <span>{t('socialProof.creators')}</span>
                            <span className="hidden md:block text-border">|</span>
                            <span>{t('socialProof.students')}</span>
                            <span className="hidden md:block text-border">|</span>
                            <span>{t('socialProof.revenue')}</span>
                        </div>
                    </div>
                </div>
            </section>

            {/* Key Differentiators */}
            <section className="py-24 border-y border-border bg-muted/30 backdrop-blur-sm">
                <div className="container mx-auto px-4 md:px-6">
                    <div className="text-center max-w-3xl mx-auto mb-16 space-y-4">
                        <h2 className="text-3xl md:text-4xl font-bold text-foreground tracking-tight">{t('differentiators.title', { appName: APP_NAME })}</h2>
                        <p className="text-muted-foreground text-lg">{t('differentiators.subtitle')}</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                        {/* AI Auto-Grading */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-14 h-14 bg-blue-500/10 rounded-2xl flex items-center justify-center mb-6 border border-blue-500/20 group-hover:scale-110 transition-transform">
                                <Sparkles className="w-7 h-7 text-blue-400" />
                            </div>
                            <h3 className="text-xl font-bold text-foreground mb-3">{t('differentiators.ai.title')}</h3>
                            <p className="text-muted-foreground leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('differentiators.ai.description')}
                            </p>
                        </div>

                        {/* Built-in Gamification */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-14 h-14 bg-amber-500/10 rounded-2xl flex items-center justify-center mb-6 border border-amber-500/20 group-hover:scale-110 transition-transform">
                                <Trophy className="w-7 h-7 text-amber-400" />
                            </div>
                            <h3 className="text-xl font-bold text-foreground mb-3">{t('differentiators.gamification.title')}</h3>
                            <p className="text-muted-foreground leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('differentiators.gamification.description')}
                            </p>
                        </div>

                        {/* Modern & Fast */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-14 h-14 bg-emerald-500/10 rounded-2xl flex items-center justify-center mb-6 border border-emerald-500/20 group-hover:scale-110 transition-transform">
                                <Zap className="w-7 h-7 text-emerald-400" />
                            </div>
                            <h3 className="text-xl font-bold text-foreground mb-3">{t('differentiators.modern.title')}</h3>
                            <p className="text-muted-foreground leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('differentiators.modern.description')}
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Features Grid */}
            <section id="features" className="py-32 relative">
                <div className="container mx-auto px-4 md:px-6 relative z-10">
                    <div className="text-center max-w-3xl mx-auto mb-20 space-y-6">
                        <Badge variant="outline" className="border-zinc-800 text-muted-foreground rounded-full px-4 py-1">
                            {t('features.badge')}
                        </Badge>
                        <h2 className="text-4xl md:text-5xl font-bold text-foreground tracking-tight">{t('features.title')}</h2>
                        <p className="text-muted-foreground text-lg leading-relaxed">
                            {t('features.subtitle')}
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {/* Rich Content Editor */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-12 h-12 bg-blue-500/10 rounded-2xl flex items-center justify-center mb-8 border border-blue-500/20 group-hover:scale-110 transition-transform">
                                <FileText className="w-6 h-6 text-blue-400" />
                            </div>
                            <h3 className="text-lg font-bold text-foreground mb-3">{t('features.editor.title')}</h3>
                            <p className="text-muted-foreground text-sm leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('features.editor.description')}
                            </p>
                        </div>

                        {/* Exam Builder */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-12 h-12 bg-purple-500/10 rounded-2xl flex items-center justify-center mb-8 border border-purple-500/20 group-hover:scale-110 transition-transform">
                                <ClipboardCheck className="w-6 h-6 text-purple-400" />
                            </div>
                            <h3 className="text-lg font-bold text-foreground mb-3">{t('features.exams.title')}</h3>
                            <p className="text-muted-foreground text-sm leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('features.exams.description')}
                            </p>
                        </div>

                        {/* Exercise System */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-12 h-12 bg-amber-500/10 rounded-2xl flex items-center justify-center mb-8 border border-amber-500/20 group-hover:scale-110 transition-transform">
                                <Code2 className="w-6 h-6 text-amber-400" />
                            </div>
                            <h3 className="text-lg font-bold text-foreground mb-3">{t('features.exercises.title')}</h3>
                            <p className="text-muted-foreground text-sm leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('features.exercises.description')}
                            </p>
                        </div>

                        {/* Stripe Payments */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-12 h-12 bg-emerald-500/10 rounded-2xl flex items-center justify-center mb-8 border border-emerald-500/20 group-hover:scale-110 transition-transform">
                                <CreditCard className="w-6 h-6 text-emerald-400" />
                            </div>
                            <h3 className="text-lg font-bold text-foreground mb-3">{t('features.payments.title')}</h3>
                            <p className="text-muted-foreground text-sm leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('features.payments.description')}
                            </p>
                        </div>

                        {/* Student Dashboard */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-12 h-12 bg-pink-500/10 rounded-2xl flex items-center justify-center mb-8 border border-pink-500/20 group-hover:scale-110 transition-transform">
                                <LayoutDashboard className="w-6 h-6 text-pink-400" />
                            </div>
                            <h3 className="text-lg font-bold text-foreground mb-3">{t('features.dashboard.title')}</h3>
                            <p className="text-muted-foreground text-sm leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('features.dashboard.description')}
                            </p>
                        </div>

                        {/* Analytics */}
                        <div className="bg-card border border-border p-8 rounded-3xl hover:bg-muted/50 transition-all duration-300 group">
                            <div className="w-12 h-12 bg-cyan-500/10 rounded-2xl flex items-center justify-center mb-8 border border-cyan-500/20 group-hover:scale-110 transition-transform">
                                <BarChart3 className="w-6 h-6 text-cyan-400" />
                            </div>
                            <h3 className="text-lg font-bold text-foreground mb-3">{t('features.analytics.title')}</h3>
                            <p className="text-muted-foreground text-sm leading-relaxed group-hover:text-muted-foreground transition-colors">
                                {t('features.analytics.description')}
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* Comparison Table */}
            <section className="py-24 border-y border-border bg-muted/30 backdrop-blur-sm">
                <div className="container mx-auto px-4 md:px-6">
                    <div className="text-center max-w-3xl mx-auto mb-16 space-y-4">
                        <h2 className="text-3xl md:text-4xl font-bold text-foreground tracking-tight">{t('comparison.title')}</h2>
                        <p className="text-muted-foreground text-lg">{t('comparison.subtitle', { appName: APP_NAME })}</p>
                    </div>

                    <div className="max-w-4xl mx-auto overflow-x-auto">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-zinc-800">
                                    <th className="text-left py-4 px-4 text-sm font-medium text-muted-foreground">{t('comparison.feature')}</th>
                                    <th className="text-center py-4 px-4">
                                        <span className="text-sm font-bold text-blue-400">{APP_NAME}</span>
                                    </th>
                                    <th className="text-center py-4 px-4 text-sm font-medium text-muted-foreground">Teachable</th>
                                    <th className="text-center py-4 px-4 text-sm font-medium text-muted-foreground">Thinkific</th>
                                    <th className="text-center py-4 px-4 text-sm font-medium text-muted-foreground">Udemy</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr className="border-b border-border">
                                    <td className="py-4 px-4 text-sm text-foreground/85">{t('comparison.rows.aiGrading')}</td>
                                    <td className="py-4 px-4 text-center"><Check className="w-5 h-5 text-emerald-400 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                </tr>
                                <tr className="border-b border-border">
                                    <td className="py-4 px-4 text-sm text-foreground/85">{t('comparison.rows.gamification')}</td>
                                    <td className="py-4 px-4 text-center"><Check className="w-5 h-5 text-emerald-400 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                </tr>
                                <tr className="border-b border-border">
                                    <td className="py-4 px-4 text-sm text-foreground/85">{t('comparison.rows.openSource')}</td>
                                    <td className="py-4 px-4 text-center"><Check className="w-5 h-5 text-emerald-400 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                    <td className="py-4 px-4 text-center"><X className="w-5 h-5 text-zinc-600 mx-auto" /></td>
                                </tr>
                                <tr className="border-b border-border">
                                    <td className="py-4 px-4 text-sm text-foreground/85">{t('comparison.rows.transactionFee')}</td>
                                    <td className="py-4 px-4 text-center text-sm font-semibold text-emerald-400">{t('comparison.rows.feeRange')}</td>
                                    <td className="py-4 px-4 text-center text-sm text-muted-foreground">5%</td>
                                    <td className="py-4 px-4 text-center text-sm text-muted-foreground">3%</td>
                                    <td className="py-4 px-4 text-center text-sm text-muted-foreground">63%</td>
                                </tr>
                                <tr>
                                    <td className="py-4 px-4 text-sm text-foreground/85">{t('comparison.rows.startingPrice')}</td>
                                    <td className="py-4 px-4 text-center text-sm font-semibold text-emerald-400">{t('comparison.rows.free')}</td>
                                    <td className="py-4 px-4 text-center text-sm text-muted-foreground">$39/mo</td>
                                    <td className="py-4 px-4 text-center text-sm text-muted-foreground">$49/mo</td>
                                    <td className="py-4 px-4 text-center text-sm text-muted-foreground">$0*</td>
                                </tr>
                            </tbody>
                        </table>
                        <p className="text-xs text-zinc-600 mt-4 text-center">{t('comparison.footnote')}</p>
                    </div>
                </div>
            </section>

            {/* Pricing Section */}
            <section className="py-32 relative">
                <div className="container mx-auto px-4 md:px-6 relative z-10">
                    <div className="text-center max-w-3xl mx-auto mb-20 space-y-6">
                        <Badge variant="outline" className="border-zinc-800 text-muted-foreground rounded-full px-4 py-1">
                            {t('pricing.badge')}
                        </Badge>
                        <h2 className="text-4xl md:text-5xl font-bold text-foreground tracking-tight">{t('pricing.title')}</h2>
                        <p className="text-muted-foreground text-lg leading-relaxed">
                            {t('pricing.subtitle')}
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-6xl mx-auto">
                        {/* Free */}
                        <div className="bg-card border border-border p-8 rounded-3xl flex flex-col">
                            <h3 className="text-lg font-bold text-foreground mb-2">{t('pricing.free.name')}</h3>
                            <div className="mb-6">
                                <span className="text-4xl font-bold text-foreground">₹0</span>
                                <span className="text-muted-foreground text-sm">/{t('pricing.mo')}</span>
                            </div>
                            <ul className="space-y-3 mb-8 flex-1">
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.free.f1')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.free.f2')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.free.f3')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.free.f4')}
                                </li>
                            </ul>
                            <Link href="/auth/sign-up">
                                <Button variant="outline" className="w-full border-zinc-700 text-foreground/85 hover:bg-zinc-800 rounded-xl">
                                    {t('pricing.getStarted')}
                                </Button>
                            </Link>
                        </div>

                        {/* Creator */}
                        <div className="bg-card border border-border p-8 rounded-3xl flex flex-col">
                            <h3 className="text-lg font-bold text-foreground mb-2">{t('pricing.creator.name')}</h3>
                            <div className="mb-6">
                                <span className="text-4xl font-bold text-foreground">₹799</span>
                                <span className="text-muted-foreground text-sm">/{t('pricing.mo')}</span>
                            </div>
                            <ul className="space-y-3 mb-8 flex-1">
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.creator.f1')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.creator.f2')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.creator.f3')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.creator.f4')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.creator.f5')}
                                </li>
                            </ul>
                            <Link href="/auth/sign-up">
                                <Button variant="outline" className="w-full border-zinc-700 text-foreground/85 hover:bg-zinc-800 rounded-xl">
                                    {t('pricing.getStarted')}
                                </Button>
                            </Link>
                        </div>

                        {/* Pro - Highlighted */}
                        <div className="bg-zinc-900/50 border-2 border-blue-600/50 p-8 rounded-3xl flex flex-col relative">
                            <Badge className="absolute -top-3 left-1/2 -translate-x-1/2 bg-blue-600 text-foreground border-0 rounded-full px-4 py-1 text-xs">
                                {t('pricing.popular')}
                            </Badge>
                            <h3 className="text-lg font-bold text-foreground mb-2">{t('pricing.pro.name')}</h3>
                            <div className="mb-6">
                                <span className="text-4xl font-bold text-foreground">₹2,499</span>
                                <span className="text-muted-foreground text-sm">/{t('pricing.mo')}</span>
                            </div>
                            <ul className="space-y-3 mb-8 flex-1">
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.pro.f1')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.pro.f2')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.pro.f3')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.pro.f4')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.pro.f5')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.pro.f6')}
                                </li>
                            </ul>
                            <Link href="/auth/sign-up">
                                <Button className="w-full bg-blue-600 hover:bg-blue-500 text-foreground font-bold rounded-xl shadow-[0_0_25px_rgba(37,99,235,0.25)]">
                                    {t('pricing.getStarted')}
                                </Button>
                            </Link>
                        </div>

                        {/* Business */}
                        <div className="bg-card border border-border p-8 rounded-3xl flex flex-col">
                            <h3 className="text-lg font-bold text-foreground mb-2">{t('pricing.business.name')}</h3>
                            <div className="mb-6">
                                <span className="text-4xl font-bold text-foreground">₹6,499</span>
                                <span className="text-muted-foreground text-sm">/{t('pricing.mo')}</span>
                            </div>
                            <ul className="space-y-3 mb-8 flex-1">
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.business.f1')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.business.f2')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.business.f3')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.business.f4')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.business.f5')}
                                </li>
                                <li className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                                    {t('pricing.business.f6')}
                                </li>
                            </ul>
                            <Link href="/auth/sign-up">
                                <Button variant="outline" className="w-full border-zinc-700 text-foreground/85 hover:bg-zinc-800 rounded-xl">
                                    {t('pricing.contactSales')}
                                </Button>
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* Final CTA */}
            <section className="py-24 relative overflow-hidden">
                <div className="container mx-auto px-4 md:px-6 relative z-10">
                    <div className="bg-gradient-to-br from-blue-600 to-blue-800 rounded-[2.5rem] p-12 md:p-20 text-center relative overflow-hidden group">
                        <div className="absolute top-0 right-0 w-96 h-96 bg-white/10 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2 transition-transform duration-1000 group-hover:scale-110" />
                        <div className="absolute bottom-0 left-0 w-64 h-64 bg-black/10 rounded-full blur-2xl translate-y-1/2 -translate-x-1/2" />

                        <div className="max-w-3xl mx-auto space-y-8 relative z-10">
                            <h2 className="text-4xl md:text-6xl font-bold text-foreground tracking-tight">
                                {t('cta.title')}
                            </h2>
                            <p className="text-blue-100 text-xl max-w-2xl mx-auto font-medium">
                                {t('cta.subtitle')}
                            </p>
                            <Link href="/auth/sign-up">
                                <Button size="lg" className="h-14 px-10 bg-white text-blue-600 hover:bg-blue-50 font-bold rounded-xl text-lg transition-all active:scale-95 shadow-xl shadow-black/10">
                                    {t('cta.button')}
                                    <ArrowRight className="ml-2 w-5 h-5" />
                                </Button>
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* Footer space */}
            <div className="h-20" />
        </div>
    );
}
