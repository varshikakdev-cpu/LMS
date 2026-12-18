import { createClient } from '@/lib/supabase/server'
import { getCurrentTenantId } from '@/lib/supabase/tenant'
import { paymentAuthLimiter } from '@/lib/rate-limit'
import { NextRequest } from 'next/server'
import { z } from 'zod'

const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional().default(''),
  category: z.enum(['lesson_task', 'exercise', 'exam_grading']),
  task_description_template: z.string().max(20000).optional().default(''),
  system_prompt_template: z.string().max(20000).optional().default(''),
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

// GET /api/teacher/templates?category=lesson_task&search=conversation
export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const tenantId = await getCurrentTenantId()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) return new Response('Unauthorized', { status: 401 })
  if (!(await requireTeacherOrAdmin(supabase, user.id, tenantId))) {
    return new Response('Forbidden', { status: 403 })
  }

  try {
    await paymentAuthLimiter.check(60, user.id)
  } catch {
    return Response.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { searchParams } = new URL(req.url)
  const category = searchParams.get('category')?.trim().slice(0, 50)
  const search = searchParams.get('search')?.trim().slice(0, 100)

  // System templates have no tenant_id; user templates are scoped to tenant
  let query = supabase
    .from('prompt_templates')
    .select('*')
    .or(`tenant_id.eq.${tenantId},tenant_id.is.null`)
    .or(`created_by.eq.${user.id},is_system.eq.true`)
    .order('is_system', { ascending: false })
    .order('created_at', { ascending: false })

  if (category) query = query.eq('category', category)
  if (search) query = query.ilike('name', `%${search}%`)

  const { data, error } = await query

  if (error) return Response.json({ error: 'Failed to load templates' }, { status: 500 })
  return Response.json(data)
}

// POST /api/teacher/templates
export async function POST(req: NextRequest) {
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

  const parsed = createTemplateSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return Response.json({ error: 'Invalid template payload' }, { status: 400 })
  }

  const { name, description, category, task_description_template, system_prompt_template, variables } = parsed.data

  const { data, error } = await supabase
    .from('prompt_templates')
    .insert({
      name,
      description,
      category,
      task_description_template,
      system_prompt_template,
      ...(variables !== undefined ? { variables } : {}),
      created_by: user.id,
      is_system: false,
      tenant_id: tenantId,
    })
    .select()
    .single()

  if (error) return Response.json({ error: 'Failed to create template' }, { status: 500 })
  return Response.json(data)
}
