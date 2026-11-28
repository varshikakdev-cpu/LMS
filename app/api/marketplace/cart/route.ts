import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { getCart, addToCart, removeFromCart, clearCart } from '@/lib/marketplace/cart-service'

async function getAuthenticatedUser() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_OR_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Cannot set cookies in server components
          }
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  return user
}

export async function GET() {
  const user = await getAuthenticatedUser()
  if (!user) {
    return NextResponse.json({
      items: [],
      item_count: 0,
      total_amount: 0,
      currency: 'USD',
      is_free_checkout: true,
      has_unavailable_items: false,
      has_already_owned_items: false,
      grouped_by_seller: [],
    })
  }

  const cart = await getCart(user.id)
  return NextResponse.json(cart)
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser()
  if (!user) {
    return NextResponse.json({ error: 'Authentication required to manage cart' }, { status: 401 })
  }

  try {
    const body = await req.json()
    const { listingId } = body

    if (!listingId || typeof listingId !== 'string') {
      return NextResponse.json({ error: 'Missing or invalid listingId' }, { status: 400 })
    }

    const result = await addToCart(user.id, listingId)
    if (!result.success) {
      const status = result.error?.includes('ALREADY_OWNED') ? 409 : 400
      return NextResponse.json({ error: result.error }, { status })
    }

    return NextResponse.json({ success: true, item: result.cartItem }, { status: 201 })
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to add item to cart' },
      { status: 500 }
    )
  }
}

export async function DELETE(req: NextRequest) {
  const user = await getAuthenticatedUser()
  if (!user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const body = await req.json().catch(() => ({}))
    const { cartItemId, clearAll } = body

    if (clearAll) {
      const result = await clearCart(user.id)
      return NextResponse.json(result)
    }

    if (!cartItemId || typeof cartItemId !== 'string') {
      return NextResponse.json({ error: 'Missing cartItemId' }, { status: 400 })
    }

    const result = await removeFromCart(user.id, cartItemId)
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to remove cart item' },
      { status: 500 }
    )
  }
}
