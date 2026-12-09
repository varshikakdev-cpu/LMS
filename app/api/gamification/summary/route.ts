import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCurrentTenantId, getCurrentUserId } from '@/lib/supabase/tenant'

export async function GET() {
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

    const admin = createAdminClient()

    const [
      profileResult,
      levelsResult,
      achievementsResult,
      recentXpResult,
      featuresResult,
      totalAchievementsResult,
      earnedCountResult,
    ] = await Promise.all([
      admin
        .from('gamification_profiles')
        .select('*')
        .eq('user_id', userId)
        .eq('tenant_id', tenantId)
        .maybeSingle(),
      admin.from('gamification_levels').select('*').order('level', { ascending: true }),
      admin
        .from('gamification_user_achievements')
        .select('earned_at, achievement:gamification_achievements(slug, title, description, tier, category, icon)')
        .eq('user_id', userId)
        .eq('tenant_id', tenantId)
        .order('earned_at', { ascending: false })
        .limit(5),
      admin
        .from('gamification_xp_transactions')
        .select('action_type, xp_amount, reference_type, created_at')
        .eq('user_id', userId)
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(10),
      admin.rpc('get_gamification_features', { _tenant_id: tenantId }),
      admin
        .from('gamification_achievements')
        .select('id', { count: 'exact', head: true })
        .eq('is_active', true)
        .or(`tenant_id.is.null,tenant_id.eq.${tenantId}`),
      admin
        .from('gamification_user_achievements')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('tenant_id', tenantId),
    ])

    const features = featuresResult.data || {
      xp: true,
      levels: true,
      streaks: true,
      leaderboard: false,
      achievements: false,
      store: false,
      custom_achievements: false,
      custom_store: false,
    }

    const profile = profileResult.data || {
      total_xp: 0,
      level: 1,
      current_streak: 0,
      longest_streak: 0,
      streak_freezes_available: 0,
      total_coins_spent: 0,
      last_activity_date: null,
    }

    const levels = levelsResult.data || []
    const currentLevel = levels.find((l) => l.level === profile.level) || levels[0]
    const nextLevel = levels.find((l) => l.level === profile.level + 1)

    const xpForCurrentLevel = currentLevel?.min_xp || 0
    const xpForNextLevel = nextLevel?.min_xp || null
    const xpProgress =
      xpForNextLevel && xpForNextLevel > xpForCurrentLevel
        ? {
            current: profile.total_xp - xpForCurrentLevel,
            required: xpForNextLevel - xpForCurrentLevel,
            percentage: Math.min(
              100,
              Math.max(
                0,
                Math.round(
                  ((profile.total_xp - xpForCurrentLevel) / (xpForNextLevel - xpForCurrentLevel)) * 100
                )
              )
            ),
          }
        : { current: 0, required: 0, percentage: 100 }

    const availableCoins = Math.max(0, Math.floor(profile.total_xp / 10) - (profile.total_coins_spent || 0))

    return NextResponse.json({
      total_xp: profile.total_xp,
      level: profile.level,
      level_title: currentLevel?.title || 'Newcomer',
      level_icon: currentLevel?.icon || null,
      xp_progress: xpProgress,
      streak: {
        current: profile.current_streak,
        longest: profile.longest_streak,
        freezes_available: profile.streak_freezes_available,
        last_activity: profile.last_activity_date,
      },
      coins: availableCoins,
      achievements: {
        earned: earnedCountResult.count || 0,
        total: totalAchievementsResult.count || 0,
        recent: (achievementsResult.data || []).map((ua: Record<string, unknown>) => {
          const ach = (ua.achievement || {}) as Record<string, unknown>
          return {
            slug: ach.slug,
            title: ach.title,
            description: ach.description,
            tier: ach.tier,
            category: ach.category,
            icon: ach.icon,
            earned_at: ua.earned_at,
          }
        }),
        newly_earned: [],
      },
      recent_xp: (recentXpResult.data || []).map((tx) => ({
        action_type: tx.action_type,
        xp_amount: tx.xp_amount,
        reference_type: tx.reference_type,
        created_at: tx.created_at,
      })),
      features,
    })
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load gamification summary' },
      { status: 500 }
    )
  }
}
