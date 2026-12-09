import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { cookieDomainForHost } from '@/lib/tenant/cookie-domain'

export async function updateSession(request: NextRequest): Promise<{ response: NextResponse; user: User | null }> {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const cookieDomain = cookieDomainForHost(request.headers.get('x-forwarded-host') || request.headers.get('host'))

  // With Fluid compute, don't put this client in a global environment
  // variable. Always create a new one on each request.
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, {
              ...options,
              ...(cookieDomain ? { domain: cookieDomain } : {}),
            })
          )
        },
      },
    }
  )

  // Do not run code between createServerClient and
  // supabase.auth.getUser(). A simple mistake could make it very hard to debug
  // issues with users being randomly logged out.

  // IMPORTANT: Only call getUser() when auth cookies exist.
  // Without this check, every unauthenticated request (bots, prefetches, public pages)
  // makes a wasted network call to Supabase Auth — causing thousands of unnecessary
  // requests that burn through rate limits.
  let user: User | null = null
  const hasAuthCookies = request.cookies.getAll().some(c => c.name.startsWith('sb-'))
  if (!hasAuthCookies) {
    return { response: supabaseResponse, user: null }
  }

  // Fast path: verify the JWT locally using cached JWKS via getClaims() (<1ms,
  // zero Auth network round-trip on asymmetric projects). Fall back to
  // getUser() when the token is near expiry (<60s), claims verification fails,
  // or symmetric HS256 triggers a server check / cookie refresh.
  const canTryClaims = typeof (supabase.auth as { getClaims?: unknown }).getClaims === 'function'
  if (canTryClaims) {
    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims()
    const claims = claimsData?.claims as Record<string, unknown> | undefined
    const exp = typeof claims?.exp === 'number' ? claims.exp : 0
    const sub = typeof claims?.sub === 'string' ? claims.sub : ''
    if (!claimsError && sub && exp * 1000 > Date.now() + 60_000) {
      user = {
        id: sub,
        aud: typeof claims?.aud === 'string' ? claims.aud : 'authenticated',
        role: typeof claims?.role === 'string' ? claims.role : 'authenticated',
        email: typeof claims?.email === 'string' ? claims.email : undefined,
        email_confirmed_at:
          typeof claims?.email_confirmed_at === 'string' ? claims.email_confirmed_at : undefined,
        phone: typeof claims?.phone === 'string' ? claims.phone : undefined,
        app_metadata:
          (claims?.app_metadata as Record<string, unknown> | undefined) ?? {},
        user_metadata:
          (claims?.user_metadata as Record<string, unknown> | undefined) ?? {},
        created_at: '',
      } as User
      return { response: supabaseResponse, user }
    }
  }

  const { data, error } = await supabase.auth.getUser()
  user = data.user

  // When the refresh token is invalid/expired, getUser() returns an error with no user.
  // The @supabase/ssr setAll callback may have already fired with the failed session,
  // but we need to explicitly clear all sb-* cookies from the response so the browser
  // deletes them. Without this, the browser's Supabase client will see stale cookies
  // and start an infinite refresh_token retry loop (400 → 429 → 400...).
  if (error && !user) {
    // Clear cookies from both the request (for downstream server components)
    // and the response (for the browser via Set-Cookie headers).
    const sbCookies = request.cookies.getAll().filter(c => c.name.startsWith('sb-'))
    for (const { name } of sbCookies) {
      request.cookies.delete(name)
      supabaseResponse.cookies.set(name, '', {
        maxAge: 0,
        path: '/',
        ...(cookieDomain ? { domain: cookieDomain } : {}),
      })
    }
  }

  return { response: supabaseResponse, user }
}
