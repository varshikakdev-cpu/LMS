import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { getCart } from '@/lib/marketplace/cart-service'
import { isPaymentSimulatorAllowed } from '@/lib/payments/simulator/guard'
import { CartView } from '@/components/marketplace/cart-view'
import type { MarketplaceCartSummary } from '@/lib/marketplace/types'

export const dynamic = 'force-dynamic'

export default async function CartPage() {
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

  let initialCart: MarketplaceCartSummary = {
    items: [],
    item_count: 0,
    total_amount: 0,
    currency: 'USD',
    is_free_checkout: true,
    has_unavailable_items: false,
    has_already_owned_items: false,
    grouped_by_seller: [],
  }

  if (user) {
    initialCart = await getCart(user.id)
  }

  const isSimulatorAllowed = isPaymentSimulatorAllowed()

  return (
    <div className="min-h-screen bg-background text-foreground pt-20 pb-16">
      <CartView
        initialCart={initialCart}
        isSimulatorAllowed={isSimulatorAllowed}
        currentUserId={user?.id}
      />
    </div>
  )
}
