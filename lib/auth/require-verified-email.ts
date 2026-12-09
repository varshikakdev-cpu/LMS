import { createClient } from '@/lib/supabase/server'

export const EMAIL_NOT_VERIFIED_ERROR =
  'Please verify your email address to use this feature. Check your inbox for the confirmation link.'

/**
 * Global switch for email verification checks. Disabled by default while
 * email confirmation is turned off; set NEXT_PUBLIC_REQUIRE_EMAIL_CONFIRMATION=true
 * when enabling email confirmation later.
 */
export const REQUIRE_EMAIL_CONFIRMATION =
  process.env.NEXT_PUBLIC_REQUIRE_EMAIL_CONFIRMATION === 'true'

/**
 * Whether the current user's email is confirmed. Email verification is async
 * (issue #436): signup never blocks on it, but sensitive actions — sending
 * invitations, connecting Stripe payouts — require a verified email when
 * REQUIRE_EMAIL_CONFIRMATION is enabled.
 */
export async function isEmailVerified(): Promise<boolean> {
  if (!REQUIRE_EMAIL_CONFIRMATION) return true
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return Boolean(user?.email_confirmed_at)
}
