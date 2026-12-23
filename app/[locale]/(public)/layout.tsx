import Script from "next/script";
import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import { ReferralTracker } from "@/components/public/referral-tracker";
import { Navbar } from "@/components/public/navbar";
import { Footer } from "@/components/public/footer";
import { PoweredByBanner } from "@/components/public/powered-by-banner";
import { hasPuckPage } from "@/lib/public/has-puck-page";
import { getCurrentTenant } from "@/lib/supabase/tenant";
import { createAdminClient } from "@/lib/supabase/admin";

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const getCachedTenantMarketingRuntime = unstable_cache(
    async (tenantId: string) => {
        try {
            const admin = createAdminClient();
            const { data: rows } = await admin
                .from('tenant_settings')
                .select('setting_key, setting_value')
                .eq('tenant_id', tenantId)
                .in('setting_key', [
                    'marketing_meta_pixel_id',
                    'marketing_ga_measurement_id',
                    'marketing_promo_enabled',
                    'marketing_promo_text',
                    'marketing_promo_link',
                ]);
            const m = new Map<string, { value?: string; enabled?: boolean }>();
            for (const r of rows ?? []) {
                m.set(r.setting_key, (r.setting_value ?? {}) as { value?: string; enabled?: boolean });
            }

            const rawPixel = String(m.get('marketing_meta_pixel_id')?.value ?? '').trim();
            const rawGa = String(m.get('marketing_ga_measurement_id')?.value ?? '').trim();
            const metaPixelId = /^\d{5,25}$/.test(rawPixel) ? rawPixel : null;
            const gaMeasurementId = /^G-[A-Z0-9]{4,25}$/i.test(rawGa) ? rawGa.toUpperCase() : null;

            const promoEnabled = Boolean(m.get('marketing_promo_enabled')?.enabled);
            const promoText = String(m.get('marketing_promo_text')?.value ?? '').trim();
            const rawPromoLink = String(m.get('marketing_promo_link')?.value ?? '').trim();
            const promoLink = /^(\/|https?:\/\/)/i.test(rawPromoLink) ? rawPromoLink : null;

            return {
                metaPixelId,
                gaMeasurementId,
                promoBanner: promoEnabled && promoText ? { text: promoText, link: promoLink } : null,
            };
        } catch {
            return { metaPixelId: null, gaMeasurementId: null, promoBanner: null };
        }
    },
    ['tenant-marketing-runtime'],
    { revalidate: 60 },
);

async function getTenantMarketingRuntime() {
    const tenant = await getCurrentTenant();
    if (!tenant || tenant.id === DEFAULT_TENANT_ID) {
        return { metaPixelId: null, gaMeasurementId: null, promoBanner: null };
    }
    return getCachedTenantMarketingRuntime(tenant.id);
}

export default async function PublicLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const [isPuckPage, marketing] = await Promise.all([
        hasPuckPage(),
        getTenantMarketingRuntime(),
    ]);

    const trackingScripts = (
        <>
            <Suspense fallback={null}>
                <ReferralTracker />
            </Suspense>
            {marketing.gaMeasurementId && (
                <>
                    <Script
                        src={`https://www.googletagmanager.com/gtag/js?id=${marketing.gaMeasurementId}`}
                        strategy="afterInteractive"
                    />
                    <Script id="tenant-ga4" strategy="afterInteractive">
                        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${marketing.gaMeasurementId}');`}
                    </Script>
                </>
            )}
            {marketing.metaPixelId && (
                <Script id="tenant-meta-pixel" strategy="afterInteractive">
                    {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${marketing.metaPixelId}');fbq('track','PageView');`}
                </Script>
            )}
        </>
    );

    const promoBar = marketing.promoBanner ? (
        <div className="bg-primary px-4 py-2 text-center text-xs font-medium text-primary-foreground sm:text-sm">
            {marketing.promoBanner.link ? (
                <a
                    href={marketing.promoBanner.link}
                    className="underline-offset-2 hover:underline"
                >
                    {marketing.promoBanner.text}
                </a>
            ) : (
                <span>{marketing.promoBanner.text}</span>
            )}
        </div>
    ) : null;

    // When a Puck page is active, it has its own header/footer — skip the shell
    if (isPuckPage) {
        return (
            <div className="flex min-h-screen flex-col">
                {promoBar}
                <main className="flex-1">
                    {children}
                </main>
                {trackingScripts}
            </div>
        )
    }

    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground selection:bg-primary/30">
            {promoBar}
            <Navbar />
            <main className="flex-1">
                {children}
            </main>
            <PoweredByBanner />
            <Footer />
            {trackingScripts}
        </div>
    );
}
