import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ShieldCheck, KeyRound, Webhook, Users, Palette, ArrowRight } from 'lucide-react'
import { getUserRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  getInstitutionAuditLogs,
  getInstitutionSeatUtilization,
} from '@/lib/institution/institution-service'
import type { InstitutionDepartment } from '@/lib/institution/types'
import { AdminBreadcrumb } from '@/components/admin/admin-breadcrumb'
import { PageHeader, PageShell } from '@/components/dashboard/page-shell'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { buttonVariants } from '@/components/ui/button'
import { SeatUtilizationWidget } from '@/components/institution/seat-utilization-widget'
import { DepartmentsManager } from '@/components/institution/departments-manager'
import { InstitutionAuditLogViewer } from '@/components/institution/institution-audit-log-viewer'

export const dynamic = 'force-dynamic'

export default async function AdminEnterprisePage() {
  const role = await getUserRole()
  if (role !== 'admin') {
    redirect('/dashboard')
  }

  const tenantId = await getCurrentTenantId()
  const admin = createAdminClient()
  const [seatUtilization, auditLogsRes, tenantRes] = await Promise.all([
    getInstitutionSeatUtilization(tenantId),
    getInstitutionAuditLogs(tenantId),
    admin.from('tenants').select('departments').eq('id', tenantId).single(),
  ])
  const departments: InstitutionDepartment[] = Array.isArray(tenantRes.data?.departments)
    ? (tenantRes.data.departments as InstitutionDepartment[])
    : []
  const initialLogs = Array.isArray(auditLogsRes) ? auditLogsRes : []

  const quickLinks = [
    {
      title: 'SSO & Identity',
      description: 'Configure SAML / OAuth single sign-on for institutional members.',
      href: '/dashboard/admin/settings',
      icon: KeyRound,
    },
    {
      title: 'SIEM & Webhooks',
      description: 'Stream security audit events and configure webhook endpoints.',
      href: '/dashboard/admin/settings/webhooks',
      icon: Webhook,
    },
    {
      title: 'AI Governance',
      description: 'Manage BYOK providers, token budgets, and minor safeguards.',
      href: '/dashboard/admin/settings/ai',
      icon: ShieldCheck,
    },
    {
      title: 'Bulk Onboarding & Cohorts',
      description: 'Import learners via CSV and assign cohorts & instructors.',
      href: '/dashboard/admin/onboarding',
      icon: Users,
    },
    {
      title: 'Institutional Branding',
      description: 'Customize colors, fonts, logos, and custom domain appearance.',
      href: '/dashboard/admin/appearance',
      icon: Palette,
    },
  ]

  return (
    <PageShell>
      <AdminBreadcrumb items={[{ label: 'Enterprise & Institution' }]} />
      <PageHeader
        title="Enterprise & Institutional Management"
        description="Manage institutional seat quotas, academic departments, audit logs, SSO, and governance controls."
      />

      <div className="space-y-6">
        <SeatUtilizationWidget seats={seatUtilization} />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {quickLinks.map((item) => {
            const Icon = item.icon
            return (
              <Card key={item.title}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                    <Icon className="h-4 w-4 text-primary" />
                    {item.title}
                  </CardTitle>
                  <CardDescription className="text-xs">{item.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Link
                    href={item.href}
                    className={buttonVariants({
                      size: 'sm',
                      variant: 'outline',
                      className: 'w-full justify-between',
                    })}
                  >
                    Open <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </CardContent>
              </Card>
            )
          })}
        </div>

        <DepartmentsManager initialDepartments={departments} />

        <InstitutionAuditLogViewer initialLogs={initialLogs} />
      </div>
    </PageShell>
  )
}
