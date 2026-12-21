/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/language-switcher";
import { getLocale, getTranslations } from 'next-intl/server';
import { MobileNavDrawer } from "@/components/public/mobile-nav-drawer";
import { getCurrentTenant } from "@/lib/supabase/tenant";
import { APP_NAME } from '@/lib/app-name';
import { NavbarTenantSwitcher } from "@/components/tenant/navbar-tenant-switcher";
import type { HeaderSettings } from "@/lib/landing-pages/types";
import type { TenantOption } from "@/components/tenant/navbar-tenant-switcher";
import { getCurrentUserId } from '@/lib/supabase/tenant'
import { isSuperAdmin } from '@/lib/supabase/get-user-role'
import { CartNavBadge } from "@/components/marketplace/cart-nav-badge";

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001'

interface NavbarProps {
    headerSettings?: HeaderSettings
}

export async function Navbar({ headerSettings }: NavbarProps = {}) {
    const [userId, locale, t, tenant] = await Promise.all([
        getCurrentUserId(),
        getLocale(),
        getTranslations('navbar'),
        getCurrentTenant(),
    ]);

    const lp = (href: string) => {
        if (!href.startsWith('/')) return href;
        if (href === `/${locale}` || href.startsWith(`/${locale}/`)) return href;
        return `/${locale}${href === '/' ? '' : href}`;
    };

    const isMainPlatform = !tenant || tenant.id === DEFAULT_TENANT_ID

    // Run branding & user-tenant lookups in parallel and skip queries that
    // aren't used on the root domain or for super admins.
    const [brandingRes, superAdmin] = await Promise.all([
        !isMainPlatform && tenant
            ? (await createClient())
                .from('tenant_settings')
                .select('setting_key, setting_value')
                .eq('tenant_id', tenant.id)
                .in('setting_key', ['site_name', 'logo_url'])
            : Promise.resolve({ data: null }),
        userId ? isSuperAdmin() : Promise.resolve(false),
    ]);

    let brandingOverrides: Record<string, string | undefined> = {};
    if (brandingRes.data) {
        brandingOverrides = brandingRes.data.reduce<Record<string, string | undefined>>((acc, s) => {
            const stored = (s.setting_value as { value?: unknown } | null)?.value;
            if (typeof stored === 'string' && stored.trim()) acc[s.setting_key] = stored;
            return acc;
        }, {});
    }

    let userTenants: TenantOption[] = [];
    const isSA = superAdmin;
    if (userId && !isSA) {
        const supabase = await createClient();
        const { data } = await supabase
            .from('tenant_users')
            .select('role, tenant:tenants(id, slug, name)')
            .eq('user_id', userId)
            .eq('status', 'active');
        userTenants = (data ?? []).flatMap((tu) => {
            const row = Array.isArray(tu.tenant) ? tu.tenant[0] : tu.tenant;
            return row ? [{ id: row.id, slug: row.slug, name: row.name, role: tu.role }] : [];
        });
    }

    const brandName = isMainPlatform
        ? APP_NAME
        : (brandingOverrides.site_name || tenant?.name || APP_NAME);
    const logoUrl = brandingOverrides.logo_url || tenant?.logo_url;
    const platformLogo = '/brand/logo-mark.svg';

    return (
        <nav className="fixed top-0 z-50 w-full border-b border-border bg-background/80 backdrop-blur-md">
            <div className="container mx-auto flex h-16 items-center justify-between px-4 md:px-6">

                {/* Logo + Tenant Branding */}
                <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                    <Link href={lp('/')} className="flex min-w-0 items-center space-x-2">
                        {logoUrl ? (
                            <img src={logoUrl} alt={brandName} className="w-8 h-8 shrink-0 rounded-lg object-cover" />
                        ) : isMainPlatform ? (
                            <img src={platformLogo} alt={brandName} className="w-8 h-8 shrink-0" />
                        ) : (
                            // The school's theme colour, via the tokens the layout resolved (#763).
                            <div className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center bg-primary">
                                <span className="font-bold text-primary-foreground">{brandName[0]?.toUpperCase()}</span>
                            </div>
                        )}
                        <span className="truncate font-bold text-base sm:text-lg text-foreground tracking-tight">
                            {brandName}
                        </span>
                    </Link>

                    {!isSA && userTenants.length > 1 && (
                        <NavbarTenantSwitcher tenants={userTenants} />
                    )}
                </div>

                {/* Center Links */}
                <div className="hidden lg:flex items-center space-x-8">
                    {isMainPlatform ? (
                        <>
                            <Link href={lp('/courses')} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                                {t('courses')}
                            </Link>
                            <Link href={lp('/features')} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                                {t('features')}
                            </Link>
                            <Link href={lp('/platform-pricing')} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                                {t('pricing')}
                            </Link>
                            <Link href={lp('/creators')} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                                {t('creators')}
                            </Link>
                        </>
                    ) : headerSettings?.navLinks && headerSettings.navLinks.length > 0 ? (
                        <>
                            {headerSettings.navLinks.map((link, idx) => (
                                <Link key={idx} href={lp(link.href)} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                                    {link.label}
                                </Link>
                            ))}
                        </>
                    ) : (
                        <>
                            <Link href={lp('/courses')} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                                {t('courses')}
                            </Link>
                            <Link href={lp('/about')} className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors">
                                {t('about')}
                            </Link>
                        </>
                    )}
                </div>

                {/* Right Actions */}
                <div className="flex shrink-0 items-center space-x-2 sm:space-x-4">
                    <CartNavBadge href={lp('/cart')} />
                    {(headerSettings?.showLanguageSwitcher !== false) && <LanguageSwitcher />}

                    {userId ? (
                        <Button nativeButton={false} variant="outline" className="hidden sm:inline-flex" render={<Link href={lp(isSA ? "/platform" : "/dashboard")} />}>
                            {t('dashboard')}
                        </Button>
                    ) : (
                        <>
                            {(headerSettings?.showLoginButton !== false) && (
                                <Button
                                    nativeButton={false}
                                    variant="ghost"
                                    className="hidden sm:inline-flex px-2.5 sm:px-4 text-muted-foreground hover:text-foreground"
                                    render={<Link href={lp('/auth/login')} />}
                                >
                                    {t('login')}
                                </Button>
                            )}
                            {headerSettings?.ctaText && headerSettings?.ctaLink ? (
                                <Button nativeButton={false} className="hidden sm:inline-flex font-medium" render={<Link href={lp(headerSettings.ctaLink)} />}>
                                    {headerSettings.ctaText}
                                </Button>
                            ) : isMainPlatform ? (
                                <Button nativeButton={false} className="hidden sm:inline-flex font-medium" render={<Link href={lp('/create-school')} />}>
                                    {t('startFree')} →
                                </Button>
                            ) : (
                                <Button nativeButton={false} className="hidden sm:inline-flex font-medium" render={<Link href={lp('/auth/sign-up?next=/join-school')} />}>
                                    {t('join')} {tenant?.name}
                                </Button>
                            )}
                        </>
                    )}

                    <MobileNavDrawer
                        isLoggedIn={Boolean(userId)}
                        dashboardHref={lp(isSA ? '/platform' : '/dashboard')}
                        dashboardLabel={t('dashboard')}
                        loginHref={headerSettings?.showLoginButton !== false ? lp('/auth/login') : undefined}
                        loginLabel={t('login')}
                        ctaHref={
                            headerSettings?.ctaLink
                                ? lp(headerSettings.ctaLink)
                                : isMainPlatform
                                  ? lp('/create-school')
                                  : lp('/auth/sign-up?next=/join-school')
                        }
                        ctaLabel={
                            headerSettings?.ctaText
                                ? headerSettings.ctaText
                                : isMainPlatform
                                  ? `${t('startFree')} →`
                                  : `${t('join')} ${tenant?.name}`
                        }
                        links={
                            isMainPlatform
                                ? [
                                      { label: t('courses'), href: lp('/courses') },
                                      { label: t('features'), href: lp('/features') },
                                      { label: t('pricing'), href: lp('/platform-pricing') },
                                      { label: t('creators'), href: lp('/creators') },
                                  ]
                                : headerSettings?.navLinks && headerSettings.navLinks.length > 0
                                  ? headerSettings.navLinks.map((l) => ({ label: l.label, href: lp(l.href) }))
                                  : [
                                        { label: t('courses'), href: lp('/courses') },
                                        { label: t('about'), href: lp('/about') },
                                    ]
                        }
                    />
                </div>
            </div>
        </nav>
    );
}
