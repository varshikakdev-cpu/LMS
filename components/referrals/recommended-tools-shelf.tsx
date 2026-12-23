import { createAdminClient } from '@/lib/supabase/admin'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { IconApps, IconExternalLink } from '@tabler/icons-react'

export async function RecommendedToolsShelf({
  tenantId,
  className = '',
}: {
  tenantId: string
  className?: string
}) {
  const admin = createAdminClient()
  const [{ data: products }, { data: tenant }] = await Promise.all([
    admin
      .from('platform_saas_products')
      .select('id, tenant_id, slug, name, app_url, tagline, commission_type, default_commission_percent')
      .eq('status', 'active')
      .eq('featured_in_lms', true)
      .neq('slug', 'lms-platform')
      .not('app_url', 'ilike', '%example.com%')
      .or(`tenant_id.eq.${tenantId},tenant_id.is.null`)
      .order('tenant_id', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: true })
      .limit(6),
    admin.from('tenants').select('slug').eq('id', tenantId).maybeSingle(),
  ])

  if (!products || products.length === 0) return null

  const refParam = tenant?.slug ? `ref=${encodeURIComponent(tenant.slug.toUpperCase())}` : ''

  return (
    <section className={`space-y-3 ${className}`} data-testid="recommended-tools-shelf">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <IconApps className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold tracking-tight">Recommended Tools &amp; Software</h2>
        </div>
        <span className="text-xs text-muted-foreground">SaaS Products</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {products.map((product) => {
          const joinChar = product.app_url.includes('?') ? '&' : '?'
          const href = refParam ? `${product.app_url}${joinChar}${refParam}` : product.app_url
          const isOrgOwned = product.tenant_id === tenantId
          return (
            <Card key={product.id} className="flex flex-col justify-between" data-testid={`tool-card-${product.slug}`}>
              <CardContent className="flex flex-col justify-between gap-4 p-4 h-full">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-sm">{product.name}</h3>
                    <Badge variant={isOrgOwned ? 'default' : 'secondary'} className="text-[10px]">
                      {isOrgOwned ? 'Organization Tool' : 'Partner Tool'}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {product.tagline || 'Explore our companion SaaS tool built for growing teams.'}
                  </p>
                </div>
                <div className="flex justify-end">
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    <Button size="sm" variant="outline">
                      Open Tool
                      <IconExternalLink className="ml-1.5 h-3.5 w-3.5" />
                    </Button>
                  </a>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </section>
  )
}
