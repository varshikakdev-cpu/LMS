import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { paymentAuthLimiter } from '@/lib/rate-limit'
import { NextRequest } from 'next/server'
import { z } from 'zod'

const uuidSchema = z.string().uuid()
const updateTemplateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  category: z.enum(['lesson_task', 'exercise', 'exam_grading']).optional(),
  task_description_template: z.string().max(20000).optional(),
  system_prompt_template: z.string().max(20000).optional(),
  variables: z
    .object({
      variables: z.array(z.string().trim().min(1).max(64)).max(50),
    })
    .optional(),
})

async function requireTeacherOrAdmin(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  tenantId: string,
) {
  const { data } = await supabase
    .from('tenant_users')
    .select('role')
    .eq('user_id', userId)
    .eq('tenant_id', tenantId)
    .eq('status', 'active')
    .in('role', ['teacher', 'admin'])
    .maybeSingle()
  return Boolean(data)
}

// PUT /api/teacher/templates/[id]
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return new Response('Unauthorized', { status: 401 })
  if (!(await requireTeacherOrAdmin(supabase, user.id, tenantId))) {
    return new Response('Forbidden', { status: 403 })
  }

  try {
    await paymentAuthLimiter.check(30, user.id)
  } catch {
    return Response.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { id } = await params
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: 'Invalid template id' }, { status: 400 })
  }

  const parsed = updateTemplateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: 'Invalid template payload' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('prompt_templates')
    .update({
      ...parsed.data,
      updated_at: new Date().toISOString()
    })
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .eq('created_by', user.id) // Only update own templates
    .select()
    .single()

  if (error) return Response.json({ error: 'Failed to update template' }, { status: 500 })
  return Response.json(data)
}

// DELETE /api/teacher/templates/[id]
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return new Response('Unauthorized', { status: 401 })
  if (!(await requireTeacherOrAdmin(supabase, user.id, tenantId))) {
    return new Response('Forbidden', { status: 403 })
  }

  try {
    await paymentAuthLimiter.check(30, user.id)
  } catch {
    return Response.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { id } = await params
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: 'Invalid template id' }, { status: 400 })
  }

  const { error } = await supabase
    .from('prompt_templates')
    .delete()
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .eq('created_by', user.id)

  if (error) return Response.json({ error: 'Failed to delete template' }, { status: 500 })
  return new Response(null, { status: 204 })
}
