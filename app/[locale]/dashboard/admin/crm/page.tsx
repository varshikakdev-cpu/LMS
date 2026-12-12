import { redirect } from 'next/navigation'
import { getActiveMemberRole } from '@/lib/supabase/get-user-role'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { createAdminClient } from '@/lib/supabase/admin'
import { listTenantLeads, listTenantStaff } from '@/app/actions/admin/crm'
import { CrmClient } from './crm-client'

export const dynamic = 'force-dynamic'

export default async function AdminCrmPage() {
  const role = await getActiveMemberRole()
  if (role !== 'admin' && role !== 'teacher') {
    redirect('/dashboard')
  }

  const tenantId = await getCurrentTenantId()
  const admin = createAdminClient()

  const [leads, staffMembers, { data: courses }] = await Promise.all([
    listTenantLeads(),
    listTenantStaff(),
    admin
      .from('courses')
      .select('course_id, title')
      .eq('tenant_id', tenantId)
      .neq('status', 'archived')
      .order('title', { ascending: true })
      .limit(200),
  ])

  return (
    <CrmClient
      initialLeads={leads}
      staffMembers={staffMembers}
      courses={(courses ?? []).map((c) => ({
        courseId: c.course_id,
        title: c.title,
      }))}
    />
  )
}
