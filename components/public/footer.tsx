import Link from "next/link";
import { getCurrentTenant } from "@/lib/supabase/tenant";
import { createAdminClient } from "@/lib/supabase/admin";
import { getLocale, getTranslations } from 'next-intl/server';
import { APP_NAME } from '@/lib/app-name';
import { IconBrandTwitter, IconBrandFacebook, IconBrandInstagram, IconBrandYoutube, IconBrandLinkedin, IconBrandTiktok, IconBrandGithub, IconBrandWhatsapp, IconBrandTelegram } from '@tabler/icons-react'
import type { FooterSettings, SocialPlatform } from "@/lib/landing-pages/types";

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001'

const SOCIAL_ICONS: Record<SocialPlatform, React.ComponentType<{ className?: string }>> = {
    twitter: IconBrandTwitter,
    facebook: IconBrandFacebook,
    instagram: IconBrandInstagram,
    youtube: IconBrandYoutube,
    linkedin: IconBrandLinkedin,
    tiktok: IconBrandTiktok,
    github: IconBrandGithub,
}

interface FooterProps {
    footerSettings?: FooterSettings
}

export async function Footer({ footerSettings }: FooterProps = {}) {
    const [tenant, locale, t, tNav, tAbout] = await Promise.all([
        getCurrentTenant(),
        getLocale(),
        getTranslations('landingPageBuilder.footer'),
        getTranslations('navbar'),
        getTranslations('about'),
    ]);
    const lp = (path: string) => `/${locale}${path}`;
    // Real product name (#730) when there's no tenant to brand this footer with
    // (the platform's own marketing pages).
    const platformName = APP_NAME;
    const brandName = tenant && tenant.id !== DEFAULT_TENANT_ID ? tenant.name : platformName;

    // Fetch organization marketing channels (Instagram, Facebook, WhatsApp, etc.)
    let marketingSocials: Array<{ label: string; href: string; icon: React.ComponentType<{ className?: string }> }> = [];
    let whatsappFabHref: string | null = null;
    if (tenant && tenant.id !== DEFAULT_TENANT_ID) {
        try {
            const admin = createAdminClient();
            const { data: rows } = await admin
                .from('tenant_settings')
                .select('setting_key, setting_value')
                .eq('tenant_id', tenant.id)
                .in('setting_key', [
                    'marketing_instagram',
                    'marketing_facebook',
                    'marketing_whatsapp',
                    'marketing_whatsapp_message',
                    'marketing_whatsapp_fab',
                    'marketing_youtube',
                    'marketing_linkedin',
                    'marketing_twitter',
                    'marketing_telegram',
                ]);
            const m = new Map<string, { value?: string; enabled?: boolean }>();
            for (const r of rows ?? []) {
                m.set(r.setting_key, (r.setting_value ?? {}) as { value?: string; enabled?: boolean });
            }
            const waRaw = (m.get('marketing_whatsapp')?.value ?? '').trim();
            const waMsg = (m.get('marketing_whatsapp_message')?.value ?? '').trim();
            let waHref = '';
            if (waRaw) {
                if (/^https?:\/\//i.test(waRaw)) {
                    waHref = waRaw;
                } else {
                    const digits = waRaw.replace(/[^\d]/g, '');
                    if (digits) {
                        waHref = `https://wa.me/${digits}${waMsg ? `?text=${encodeURIComponent(waMsg)}` : ''}`;
                    }
                }
            }
            if (waHref && m.get('marketing_whatsapp_fab')?.enabled) {
                whatsappFabHref = waHref;
            }
            const candidates: Array<{ label: string; href: string; icon: React.ComponentType<{ className?: string }> }> = [
                { label: 'Instagram', href: (m.get('marketing_instagram')?.value ?? '').trim(), icon: IconBrandInstagram },
                { label: 'Facebook', href: (m.get('marketing_facebook')?.value ?? '').trim(), icon: IconBrandFacebook },
                { label: 'WhatsApp', href: waHref, icon: IconBrandWhatsapp },
                { label: 'YouTube', href: (m.get('marketing_youtube')?.value ?? '').trim(), icon: IconBrandYoutube },
                { label: 'LinkedIn', href: (m.get('marketing_linkedin')?.value ?? '').trim(), icon: IconBrandLinkedin },
                { label: 'X', href: (m.get('marketing_twitter')?.value ?? '').trim(), icon: IconBrandTwitter },
                { label: 'Telegram', href: (m.get('marketing_telegram')?.value ?? '').trim(), icon: IconBrandTelegram },
            ];
            marketingSocials = candidates.filter((c) => /^https?:\/\//i.test(c.href));
        } catch {
            // Non-blocking: footer still renders if settings read fails
        }
    }

    // If footerSettings is provided, render custom footer
    if (footerSettings) {
        return (
            <footer className="border-t border-border bg-muted/50 py-12">
                <div className="container mx-auto px-4">
                    <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
                        {/* Brand column */}
                        <div>
                            <h3 className="font-bold text-lg mb-4 text-foreground">{brandName}</h3>
                            {footerSettings.description && (
                                <p className="text-muted-foreground text-sm">{footerSettings.description}</p>
                            )}
                            {footerSettings.socialLinks && footerSettings.socialLinks.length > 0 ? (
                                <div className="flex items-center gap-3 mt-4">
                                    {footerSettings.socialLinks.map((link, idx) => {
                                        const Icon = SOCIAL_ICONS[link.platform]
                                        if (!Icon) return null
                                        return (
                                            <a
                                                key={idx}
                                                href={link.url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-muted-foreground hover:text-foreground transition-colors"
                                                title={link.platform}
                                            >
                                                <Icon className="w-5 h-5" />
                                            </a>
                                        )
                                    })}
                                </div>
                            ) : marketingSocials.length > 0 ? (
                                <div className="flex items-center gap-3 mt-4">
                                    {marketingSocials.map((item) => {
                                        const Icon = item.icon;
                                        return (
                                            <a
                                                key={item.label}
                                                href={item.href}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-muted-foreground hover:text-foreground transition-colors"
                                                title={item.label}
                                                aria-label={item.label}
                                            >
                                                <Icon className="w-5 h-5" />
                                            </a>
                                        );
                                    })}
                                </div>
                            ) : null}
                        </div>

                        {/* Custom columns */}
                        {footerSettings.columns?.map((column, idx) => (
                            <div key={idx}>
                                <h4 className="font-semibold text-foreground mb-4">{column.title}</h4>
                                <ul className="space-y-2 text-sm text-muted-foreground">
                                    {column.links?.map((link, linkIdx) => (
                                        <li key={linkIdx}>
                                            <a href={link.href} className="hover:text-foreground transition-colors">
                                                {link.label}
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                    </div>

                    <div className="mt-12 pt-8 border-t border-border text-center text-sm text-muted-foreground">
                        {footerSettings.copyrightText || `\u00A9 ${new Date().getFullYear()} ${brandName}. ${t('allRightsReserved')}`}
                    </div>
                </div>
                {whatsappFabHref && (
                    <a
                        href={whatsappFabHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Chat on WhatsApp"
                        title="Chat on WhatsApp"
                        className="fixed bottom-5 right-5 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition-transform hover:scale-105 hover:bg-emerald-600"
                    >
                        <IconBrandWhatsapp className="h-6 w-6" />
                    </a>
                )}
            </footer>
        )
    }

    // Default footer (#730): every link must resolve to a route that
    // actually exists under app/[locale]/(public)/ — a school that hasn't
    // configured its own footer yet gets Courses, Pricing and About, not
    // "Instructors" / "Careers" / "Contact" / legal pages that were never built.
    return (
        <footer className="border-t border-border bg-muted/50 py-12">
            <div className="container mx-auto px-4">
                <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
                    <div>
                        <h3 className="font-bold text-lg mb-4 text-foreground">{brandName}</h3>
                        <p className="text-muted-foreground text-sm">
                            {t('defaultDescription')}
                        </p>
                        {marketingSocials.length > 0 && (
                            <div className="flex items-center gap-3 mt-4">
                                {marketingSocials.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <a
                                            key={item.label}
                                            href={item.href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-muted-foreground hover:text-foreground transition-colors"
                                            title={item.label}
                                            aria-label={item.label}
                                        >
                                            <Icon className="w-5 h-5" />
                                        </a>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    <div>
                        <h4 className="font-semibold text-foreground mb-4">{t('platform')}</h4>
                        <ul className="space-y-2 text-sm text-muted-foreground">
                            <li><Link href={lp('/courses')} className="hover:text-foreground transition-colors">{t('courses')}</Link></li>
                            <li>
                                <Link
                                    href={lp(!tenant || tenant.id === DEFAULT_TENANT_ID ? '/platform-pricing' : '/pricing')}
                                    className="hover:text-foreground transition-colors"
                                >
                                    {t('pricing')}
                                </Link>
                            </li>
                            {(!tenant || tenant.id === DEFAULT_TENANT_ID) && (
                                <>
                                    <li><Link href={lp('/features')} className="hover:text-foreground transition-colors">{tNav('features')}</Link></li>
                                    <li><Link href={lp('/creators')} className="hover:text-foreground transition-colors">{tNav('creators')}</Link></li>
                                </>
                            )}
                        </ul>
                    </div>

                    <div>
                        <h4 className="font-semibold text-foreground mb-4">{t('company')}</h4>
                        <ul className="space-y-2 text-sm text-muted-foreground">
                            <li><Link href={lp('/about')} className="hover:text-foreground transition-colors">{t('aboutUs')}</Link></li>
                            <li><Link href={lp('/contact')} className="hover:text-foreground transition-colors">{tAbout('contact')}</Link></li>
                        </ul>
                    </div>
                </div>

                <div className="mt-12 pt-8 border-t border-border text-center text-sm text-muted-foreground">
                    &copy; {new Date().getFullYear()} {brandName}. {t('allRightsReserved')}
                </div>
            </div>
            {whatsappFabHref && (
                <a
                    href={whatsappFabHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Chat on WhatsApp"
                    title="Chat on WhatsApp"
                    className="fixed bottom-5 right-5 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition-transform hover:scale-105 hover:bg-emerald-600"
                >
                    <IconBrandWhatsapp className="h-6 w-6" />
                </a>
            )}
        </footer>
    );
}
