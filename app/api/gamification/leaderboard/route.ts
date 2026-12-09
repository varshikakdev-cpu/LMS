import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'

function getWeekStart(): Date {
  const now = new Date()
  const day = now.getDay()
  const diff = now.getDate() - day + (day === 0 ? -6 : 1)
  const weekStart = new Date(now.getFullYear(), now.getMonth(), diff)
  weekStart.setHours(0, 0, 0, 0)
  return weekStart
}

function getMonthStart(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), 1)
}

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    const [{ data: { user } }, headerUserId, tenantId] = await Promise.all([
      supabase.auth.getUser(),
      getCurrentUserId(),
      getCurrentTenantId(),
    ])
    const userId = user?.id ?? headerUserId

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const searchParams = request.nextUrl.searchParams
    const timeframe = searchParams.get('timeframe') || 'weekly'
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1), 100)
    const offset = Math.max(parseInt(searchParams.get('offset') || '0', 10) || 0, 0)

    const admin = createAdminClient()

    const { data: features } = await admin.rpc('get_gamification_features', { _tenant_id: tenantId })
    const featureObj = features as { leaderboard?: boolean } | null
    if (!featureObj?.leaderboard) {
      return NextResponse.json(
        { error: 'Leaderboard is not available on your plan', feature_locked: true },
        { status: 403 }
      )
    }

    if (timeframe === 'all_time') {
      const { data: gamProfiles } = await admin
        .from('gamification_profiles')
        .select('user_id, total_xp, level, current_streak')
        .eq('tenant_id', tenantId)
        .order('total_xp', { ascending: false })
        .range(offset, offset + limit - 1)

      if (!gamProfiles || gamProfiles.length === 0) {
        return NextResponse.json([])
      }

      const userIds = gamProfiles.map((p) => p.user_id)
      const { data: profilesData } = await admin
        .from('profiles')
        .select('id, full_name, avatar_url, username')
        .in('id', userIds)

      const profileMap = new Map((profilesData || []).map((p) => [p.id, p]))
      return NextResponse.json(
        gamProfiles.map((p, i) => {
          const userProfile = profileMap.get(p.user_id)
          return {
            rank: offset + i + 1,
            user_id: p.user_id,
            full_name: userProfile?.full_name || null,
            avatar_url: userProfile?.avatar_url || null,
            username: userProfile?.username || null,
            xp: p.total_xp,
            level: p.level,
            current_streak: p.current_streak,
          }
        })
      )
    }

    const periodStart = timeframe === 'weekly' ? getWeekStart() : getMonthStart()
    const { data: transactions } = await admin
      .from('gamification_xp_transactions')
      .select('user_id, xp_amount')
      .eq('tenant_id', tenantId)
      .gte('created_at', periodStart.toISOString())

    const xpMap = new Map<string, number>()
    for (const tx of transactions || []) {
      xpMap.set(tx.user_id, (xpMap.get(tx.user_id) || 0) + tx.xp_amount)
    }

    const sorted = Array.from(xpMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(offset, offset + limit)

    if (sorted.length === 0) {
      return NextResponse.json([])
    }

    const userIds = sorted.map(([uid]) => uid)
    const [{ data: profilesData }, { data: gamProfiles }] = await Promise.all([
      admin.from('profiles').select('id, full_name, avatar_url, username').in('id', userIds),
      admin
        .from('gamification_profiles')
        .select('user_id, level, current_streak')
        .eq('tenant_id', tenantId)
        .in('user_id', userIds),
    ])

    const profileMap = new Map((profilesData || []).map((p) => [p.id, p]))
    const gamMap = new Map((gamProfiles || []).map((p) => [p.user_id, p]))

    return NextResponse.json(
      sorted.map(([uid, xp], i) => {
        const userProfile = profileMap.get(uid)
        const gamProfile = gamMap.get(uid)
        return {
          rank: offset + i + 1,
          user_id: uid,
          full_name: userProfile?.full_name || null,
          avatar_url: userProfile?.avatar_url || null,
          username: userProfile?.username || null,
          xp,
          level: gamProfile?.level || 1,
          current_streak: gamProfile?.current_streak || 0,
        }
      })
    )
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load leaderboard' },
      { status: 500 }
    )
  }
}
