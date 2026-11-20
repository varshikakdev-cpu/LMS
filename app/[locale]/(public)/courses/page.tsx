import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentTenantId } from "@/lib/supabase/tenant";
import { CourseCard } from "@/components/public/course-card";
import { CourseSearchBar } from "@/components/shared/course-search-bar";
import { Search, Sparkles } from "lucide-react";
import { getTranslations } from 'next-intl/server';
import type { Metadata } from 'next';
import { buildPageMetadata, getSeoContext } from '@/lib/seo';
import { pickCourseProduct, type LinkedProduct } from '@/lib/course-pricing';
import { JsonLd, itemListJsonLd } from '@/lib/structured-data';
import { withSlug } from '@/lib/slug';
import { getMarketplaceListings, getMarketplaceCategories } from '@/lib/marketplace/catalog-service';
import { MarketplaceFilterBar } from '@/components/marketplace/marketplace-filter-bar';
import { MarketplaceCourseCard } from '@/components/marketplace/marketplace-course-card';
import { MarketplacePagination } from '@/components/marketplace/marketplace-pagination';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    const tenantId = await getCurrentTenantId();
    if (tenantId === DEFAULT_TENANT_ID) {
        return buildPageMetadata({
            title: 'Global Course Marketplace — Explore Top Academies',
            description: 'Discover accredited courses, interactive coding labs, and verifiable Open Badges from top educational institutions.',
            path: '/courses',
            locale,
        });
    }
    const t = await getTranslations({ locale, namespace: 'seo' });
    return buildPageMetadata({ title: t('courses.title'), description: t('courses.description'), path: '/courses', locale });
}

export default async function CoursesPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>
    searchParams: Promise<{
        search?: string
        category?: string
        preview?: string
        level?: 'all_levels' | 'beginner' | 'intermediate' | 'advanced' | 'all'
        duration?: 'under_2h' | '2h_to_5h' | 'over_5h' | 'all'
        sort?: 'newest' | 'popular' | 'duration_asc' | 'duration_desc' | 'title_asc'
        page?: string
    }>
}) {
    const { locale } = await params;
    const { search, category, preview, level, duration, sort, page } = await searchParams;
    const tenantId = await getCurrentTenantId();

    // -------------------------------------------------------------------------
    // ROOT DOMAIN: Global Cross-Tenant Course Marketplace
    // -------------------------------------------------------------------------
    if (tenantId === DEFAULT_TENANT_ID) {
        const { baseUrl } = await getSeoContext();
        const [marketplaceResult, marketplaceCategories] = await Promise.all([
            getMarketplaceListings({
                search,
                category,
                level: level || 'all',
                duration: duration || 'all',
                sort: sort || 'newest',
                page: Number(page) || 1,
                pageSize: 12,
            }),
            getMarketplaceCategories(),
        ]);

        const catalogStructuredData = marketplaceResult.listings.length > 0
            ? itemListJsonLd(marketplaceResult.listings.map((item) => ({
                name: item.title,
                url: `${baseUrl}/${locale}/courses/${item.slug}`,
            })))
            : null;

        const hasActiveFilters =
            !!search ||
            (!!category && category !== 'all') ||
            (!!level && level !== 'all') ||
            (!!duration && duration !== 'all') ||
            (!!sort && sort !== 'newest');

        return (
            <div className="min-h-screen bg-background text-foreground">
                {catalogStructuredData && <JsonLd data={catalogStructuredData} />}
                <div className="container mx-auto py-16 px-4 md:px-8 max-w-7xl">
                    {/* Marketplace Header */}
                    <div className="mb-10 space-y-3 max-w-3xl">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-xs font-semibold text-primary">
                            <Sparkles className="w-3.5 h-3.5" />
                            Global Learning Marketplace
                        </span>
                        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-foreground text-balance">
                            Explore Courses from Top Academies
                        </h1>
                        <p className="text-muted-foreground text-base sm:text-lg leading-relaxed">
                            Discover expert-led courses, hands-on interactive coding laboratories, and verifiable credentials from authorized academic institutions.
                        </p>
                    </div>

                    {/* Filter Bar */}
                    <MarketplaceFilterBar
                        categories={marketplaceCategories}
                        initialSearch={search || ''}
                        initialCategory={category || 'all'}
                        initialLevel={level || 'all'}
                        initialDuration={duration || 'all'}
                        initialSort={sort || 'newest'}
                    />

                    {/* Results count toolbar */}
                    <div className="mb-6 flex items-center justify-between text-xs font-medium text-muted-foreground">
                        <span>
                            Showing {marketplaceResult.listings.length} of {marketplaceResult.totalCount} approved course{marketplaceResult.totalCount === 1 ? '' : 's'}
                        </span>
                        {hasActiveFilters && (
                            <span className="text-primary">
                                Filtered view
                            </span>
                        )}
                    </div>

                    {/* Course Cards Grid */}
                    {marketplaceResult.listings.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                            {marketplaceResult.listings.map((listing) => (
                                <MarketplaceCourseCard key={listing.listing_id} listing={listing} />
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-28 bg-muted/20 rounded-3xl border border-dashed border-border flex flex-col items-center gap-5">
                            <div className="p-5 bg-muted rounded-full border border-border">
                                <Search className="w-10 h-10 text-muted-foreground" aria-hidden="true" />
                            </div>
                            <div className="space-y-1.5 max-w-md mx-auto px-4">
                                <h2 className="text-xl font-bold text-foreground">
                                    {hasActiveFilters ? 'No matching courses found' : 'No courses currently available'}
                                </h2>
                                <p className="text-muted-foreground text-xs leading-relaxed">
                                    {hasActiveFilters
                                        ? 'Try adjusting your search terms, changing the category, or clearing your active filters.'
                                        : 'Approved public courses will appear here once published by authorized academies.'}
                                </p>
                            </div>
                        </div>
                    )}

                    {/* Pagination */}
                    <MarketplacePagination
                        currentPage={marketplaceResult.currentPage}
                        totalPages={marketplaceResult.totalPages}
                    />
                </div>
            </div>
        );
    }

    // -------------------------------------------------------------------------
    // TENANT SUBDOMAIN: School-Specific Course Catalog
    // -------------------------------------------------------------------------
    const previewOnly = preview === '1';
    const t = await getTranslations('coursesCatalog');
    const tSearch = await getTranslations('courseSearch');
    const supabase = await createClient();

    // Sanitize search input — strip special characters used in ilike patterns
    const sanitizedSearch = search?.replace(/[%_\\]/g, '') || '';

    // Fetch categories for filter pills
    const { data: categories } = await supabase
        .from('course_categories')
        .select('id, name')
        .eq('tenant_id', tenantId)
        .order('name');

    // Build course query with filters
    let query = supabase
        .from("courses")
        .select(`
            course_id,
            title,
            description,
            thumbnail_url,
            status,
            created_at,
            published_at,
            category_id,
            category:course_categories (
                id,
                name
            ),
            author:profiles!courses_author_profile_fkey (
                id,
                full_name,
                avatar_url
            )
        `)
        .eq('tenant_id', tenantId)
        .eq("status", "published")
        .order("created_at", { ascending: false });

    // Apply search filter
    if (sanitizedSearch) {
        query = query.or(`title.ilike.%${sanitizedSearch}%,description.ilike.%${sanitizedSearch}%`);
    }

    // Apply category filter
    if (category) {
        query = query.eq('category_id', category);
    }

    const { data: courses } = await query;

    // Fetch product prices for all courses in one query
    const courseIds = courses?.map(c => c.course_id) || [];
    const productMap: Record<number, { price: number; currency: string | null }> = {};

    // Published-lesson counts via admin client
    const lessonCountMap: Record<number, number> = {};
    const previewCountMap: Record<number, number> = {};
    if (courseIds.length > 0) {
        const { data: lessonRows } = await createAdminClient()
            .from('lessons')
            .select('id, course_id, is_preview')
            .eq('tenant_id', tenantId)
            .eq('status', 'published')
            .in('course_id', courseIds);

        if (lessonRows) {
            for (const l of lessonRows) {
                lessonCountMap[l.course_id] = (lessonCountMap[l.course_id] || 0) + 1;
                if (l.is_preview) {
                    previewCountMap[l.course_id] = (previewCountMap[l.course_id] || 0) + 1;
                }
            }
        }

        const { data: productCourses } = await supabase
            .from('product_courses')
            .select(`
                course_id,
                product:products!inner (
                    product_id,
                    price,
                    currency,
                    status
                )
            `)
            .eq('tenant_id', tenantId)
            .in('course_id', courseIds);

        if (productCourses) {
            const courseProducts: Record<number, { price: number; currency: string | null }[]> = {};
            for (const pc of productCourses) {
                if (!pc.product) continue;
                const p = Array.isArray(pc.product) ? pc.product[0] : pc.product;
                if (!p || p.status !== 'active') continue;
                if (!courseProducts[pc.course_id]) courseProducts[pc.course_id] = [];
                courseProducts[pc.course_id].push({
                    price: Number(p.price),
                    currency: p.currency,
                });
            }
            for (const [cId, prods] of Object.entries(courseProducts)) {
                const picked = pickCourseProduct(prods);
                if (picked) productMap[Number(cId)] = { price: Number(picked.price), currency: picked.currency };
            }
        }
    }

    const enrichedCourses = (courses || []).map(course => {
        const categoryObj = Array.isArray(course.category) ? course.category[0] : course.category;
        const authorObj = Array.isArray(course.author) ? course.author[0] : course.author;
        return {
            ...course,
            category: categoryObj ?? null,
            author: authorObj ?? null,
            lessonCount: lessonCountMap[course.course_id] || 0,
            publishedLessonCount: lessonCountMap[course.course_id] || 0,
            previewLessonCount: previewCountMap[course.course_id] || 0,
            price: productMap[course.course_id]?.price ?? null,
            currency: productMap[course.course_id]?.currency ?? null,
        };
    }).filter(course => !previewOnly || course.previewLessonCount > 0) || [];

    const hasActiveFilters = Boolean(sanitizedSearch || category || previewOnly);
    const { baseUrl } = await getSeoContext();
    const catalogStructuredData = !hasActiveFilters && enrichedCourses.length > 0
        ? itemListJsonLd(enrichedCourses.map((course) => ({
            name: course.title,
            url: `${baseUrl}/${locale}/courses/${withSlug(course.course_id, course.title)}`,
        })))
        : null;

    return (
        <div className="min-h-screen bg-background text-foreground">
            {catalogStructuredData && <JsonLd data={catalogStructuredData} />}
            <div className="container mx-auto py-16 px-4 md:px-8">
                {/* Header */}
                <div className="mb-12 space-y-4 max-w-2xl">
                    <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-balance">
                        {t('title')}
                    </h1>
                    <p className="text-muted-foreground text-lg leading-relaxed">
                        {t('description')}
                    </p>
                </div>

                {/* Search & Category Filter */}
                <CourseSearchBar
                    categories={categories || []}
                    currentSearch={sanitizedSearch}
                    currentCategory={category}
                    showPreviewFilter
                    currentPreviewOnly={previewOnly}
                />

                {/* Results count */}
                <div className="mb-8 text-sm text-muted-foreground">
                    {t('toolbar.showing', { count: enrichedCourses.length })}
                </div>

                {/* Courses Grid */}
                {enrichedCourses.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
                        {enrichedCourses.map((course) => (
                            <CourseCard key={course.course_id} course={course} />
                        ))}
                    </div>
                ) : (
                    <div className="text-center py-32 bg-muted/30 rounded-2xl border border-dashed border-border flex flex-col items-center gap-6">
                        <div className="p-6 bg-muted rounded-full border border-border">
                            <Search className="w-12 h-12 text-muted-foreground" aria-hidden="true" />
                        </div>
                        <div className="space-y-2">
                            <h2 className="text-2xl font-bold text-foreground text-balance">
                                {hasActiveFilters ? tSearch('noResults') : t('emptyState.title')}
                            </h2>
                            <p className="text-muted-foreground text-base max-w-sm mx-auto">
                                {!hasActiveFilters && t('emptyState.description')}
                            </p>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
