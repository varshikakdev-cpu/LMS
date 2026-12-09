import fs from 'node:fs'
import path from 'node:path'
import { createClient } from '@supabase/supabase-js'

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {}
  const raw = fs.readFileSync(filePath, 'utf8')
  const env = {}
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx === -1) continue
    const key = trimmed.slice(0, idx).trim()
    let val = trimmed.slice(idx + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    } else {
      const hashIdx = val.indexOf(' #')
      if (hashIdx !== -1) val = val.slice(0, hashIdx).trim()
    }
    env[key] = val
  }
  return env
}

const env = { ...loadEnv(path.join(process.cwd(), '.env.local')), ...process.env }
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY
const username = (env.SUPER_ADMIN_USERNAME || 'sankar').trim()
const email = (env.SUPER_ADMIN_EMAIL || `${username}@makt.local`).trim().toLowerCase()
const password = env.SUPER_ADMIN_PASSWORD || 'pasword123'

if (!supabaseUrl || !serviceKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function main() {
  const { data: listed, error: listErr } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  })
  if (listErr) throw listErr

  let user = listed.users.find((u) => u.email?.toLowerCase() === email)

  if (user) {
    const { data: updated, error: updErr } = await supabase.auth.admin.updateUserById(user.id, {
      password,
      email_confirm: true,
      user_metadata: { ...user.user_metadata, full_name: username, username },
    })
    if (updErr) throw updErr
    user = updated.user
  } else {
    const { data: created, error: crtErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: username, username },
    })
    if (crtErr) throw crtErr
    user = created.user
  }

  await supabase.from('profiles').upsert({
    id: user.id,
    full_name: username,
    username,
  })

  // Replace previous default super admin with env-seeded Super Admin
  await supabase.from('super_admins').delete().neq('user_id', user.id)
  const { error: saErr } = await supabase
    .from('super_admins')
    .upsert({ user_id: user.id }, { onConflict: 'user_id' })
  if (saErr) throw saErr

  // Ensure Super Admin has no school tenant_users memberships
  await supabase.from('tenant_users').delete().eq('user_id', user.id)

  console.log(JSON.stringify({ ok: true, userId: user.id, username, email }))
}

main().catch((err) => {
  console.error('Seed Super Admin failed:', err)
  process.exit(1)
})
