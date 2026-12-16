'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ShoppingCart,
  Trash2,
  Building2,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ShieldAlert,
  Loader2,
  Sparkles,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { MarketplaceCartSummary, SimulatedPaymentScenario } from '@/lib/marketplace/types'

interface CartViewProps {
  initialCart: MarketplaceCartSummary
  isSimulatorAllowed: boolean
  currentUserId?: string
}

export function CartView({
  initialCart,
  isSimulatorAllowed,
  currentUserId,
}: CartViewProps) {
  const router = useRouter()
  const [cart, setCart] = useState<MarketplaceCartSummary>(initialCart)
  const [isRemoving, setIsRemoving] = useState<string | null>(null)
  const [isCheckingOut, setIsCheckingOut] = useState(false)
  const [selectedScenario, setSelectedScenario] = useState<SimulatedPaymentScenario>('success')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  const handleRemoveItem = async (cartItemId: string) => {
    setIsRemoving(cartItemId)
    setErrorMsg(null)

    try {
      const res = await fetch('/api/marketplace/cart', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cartItemId }),
      })

      if (!res.ok) {
        const data = await res.json()
        setErrorMsg(data.error || 'Failed to remove item.')
      } else {
        // Refresh cart
        const updated = await fetch('/api/marketplace/cart').then((r) => r.json())
        setCart(updated)
      }
    } catch {
      setErrorMsg('Failed to remove item. Please retry.')
    } finally {
      setIsRemoving(null)
    }
  }

  const handleCheckout = async () => {
    if (!currentUserId) {
      router.push('/auth/login?next=/cart')
      return
    }

    setIsCheckingOut(true)
    setErrorMsg(null)
    setStatusMsg(null)

    try {
      // 1. Create order
      const createRes = await fetch('/api/marketplace/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: `cart-${currentUserId}-${Date.now()}`,
        }),
      })

      const createData = await createRes.json()
      if (!createRes.ok || !createData.success) {
        setErrorMsg(createData.error || 'Failed to initiate checkout.')
        setIsCheckingOut(false)
        return
      }

      const order = createData.order

      // If already completed (e.g. 100% free course)
      if (createData.isCompleted || order.is_free) {
        router.push(`/checkout/success?order_id=${order.id}`)
        return
      }

      // 2. Paid course path
      if (!isSimulatorAllowed) {
        setErrorMsg(
          'Online payment gateway is currently being established. Paid checkout will become available upon live gateway activation.'
        )
        setIsCheckingOut(false)
        return
      }

      // 3. QA / Dev Payment Simulation
      setStatusMsg(`Simulating payment with scenario: "${selectedScenario}"...`)
      const simRes = await fetch('/api/marketplace/checkout/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          scenario: selectedScenario,
        }),
      })

      const simData = await simRes.json()
      if (!simRes.ok || !simData.success) {
        setErrorMsg(simData.error || 'Payment simulation failed.')
        setIsCheckingOut(false)
        return
      }

      if (simData.newOrderStatus === 'completed') {
        router.push(`/checkout/success?order_id=${order.id}`)
      } else {
        setErrorMsg(
          `Simulated payment ended with state: "${simData.newOrderStatus}". No course entitlement was granted.`
        )
        setIsCheckingOut(false)
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected checkout error.')
      setIsCheckingOut(false)
    }
  }

  // Empty cart view
  if (cart.items.length === 0) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
        <div className="w-16 h-16 rounded-2xl bg-muted/50 border flex items-center justify-center text-muted-foreground mb-4">
          <ShoppingCart className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-foreground">Your shopping cart is empty</h2>
        <p className="text-sm text-muted-foreground max-w-sm mt-1 mb-6">
          Explore courses offered by leading academies and master new skills.
        </p>
        <Link
          href="/courses"
          className={cn(buttonVariants({ size: 'lg' }), 'rounded-xl font-semibold gap-2')}
        >
          Browse Marketplace Courses
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    )
  }

  const hasBlockingIssues = cart.has_unavailable_items || cart.has_already_owned_items

  return (
    <div className="container mx-auto max-w-6xl px-4 sm:px-6 py-12">
      <div className="flex items-center justify-between mb-8 pb-4 border-b">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
            Marketplace Cart
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review your selected courses and proceed to enrollment
          </p>
        </div>
        <div className="text-sm font-semibold text-muted-foreground">
          {cart.item_count} course{cart.item_count > 1 ? 's' : ''} in cart
        </div>
      </div>

      {/* Global Alerts */}
      {errorMsg && (
        <div className="mb-6 p-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-sm flex items-start gap-3">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="leading-relaxed">{errorMsg}</div>
        </div>
      )}

      {statusMsg && (
        <div className="mb-6 p-4 rounded-xl border border-primary/30 bg-primary/10 text-primary text-sm flex items-start gap-3">
          <Loader2 className="w-5 h-5 shrink-0 animate-spin mt-0.5" />
          <div className="leading-relaxed">{statusMsg}</div>
        </div>
      )}

      {cart.has_unavailable_items && (
        <div className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-sm flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Unavailable Course in Cart</p>
            <p className="text-xs mt-0.5">
              One or more items are no longer published or have been suspended by the platform. Please remove them before checkout.
            </p>
          </div>
        </div>
      )}

      {cart.has_already_owned_items && (
        <div className="mb-6 p-4 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-900 dark:text-blue-200 text-sm flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Already Enrolled Course Detected</p>
            <p className="text-xs mt-0.5">
              You already own one of these courses. Please remove it from your cart to proceed.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Cart Line Items */}
        <div className="lg:col-span-8 space-y-6">
          {cart.grouped_by_seller.map((group) => (
            <Card key={group.seller_tenant_id} className="border border-border bg-card rounded-2xl overflow-hidden">
              <div className="px-6 py-3.5 bg-muted/40 border-b flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  <Building2 className="w-4 h-4 text-primary" />
                  <span>Offered by {group.seller_name}</span>
                </div>
                <div className="text-muted-foreground font-medium">
                  Subtotal: ${group.subtotal.toFixed(2)}
                </div>
              </div>

              <div className="divide-y divide-border">
                {group.items.map((item) => (
                  <div key={item.id} className="p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-4">
                      {item.thumbnail_url ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={item.thumbnail_url}
                          alt={item.course_title}
                          className="w-20 h-14 rounded-lg object-cover border shrink-0"
                        />
                      ) : (
                        <div className="w-20 h-14 rounded-lg bg-muted flex items-center justify-center shrink-0 text-muted-foreground">
                          <ShoppingCart className="w-6 h-6" />
                        </div>
                      )}

                      <div className="space-y-1">
                        <h3 className="font-bold text-base text-foreground leading-snug">
                          {item.course_title}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Lifetime enrollment &bull; Verifiable Credential
                        </p>

                        {!item.is_available && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-destructive">
                            <AlertCircle className="w-3 h-3" />
                            Listing currently unavailable
                          </span>
                        )}

                        {item.already_owned && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                            <CheckCircle2 className="w-3 h-3" />
                            Already in your learning dashboard
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-6 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-0 border-border">
                      <div className="text-right">
                        <span className="text-lg font-bold text-foreground">
                          {item.is_free ? 'Free' : `$${item.price.toFixed(2)}`}
                        </span>
                      </div>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveItem(item.id)}
                        disabled={isRemoving === item.id}
                        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg p-2"
                        aria-label="Remove course from cart"
                      >
                        {isRemoving === item.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>

        {/* Right Column: Order Summary & Checkout */}
        <div className="lg:col-span-4 space-y-6">
          <Card className="border border-border bg-card rounded-2xl p-6 space-y-5 shadow-sm">
            <h2 className="text-lg font-bold text-foreground">Order Summary</h2>

            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Selected Courses</span>
                <span>{cart.item_count}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>${cart.total_amount.toFixed(2)}</span>
              </div>
              <div className="border-t pt-2.5 flex justify-between font-bold text-base text-foreground">
                <span>Total Amount</span>
                <span>${cart.total_amount.toFixed(2)} {cart.currency}</span>
              </div>
            </div>

            {/* QA Simulator Scenario Selector (Only visible when simulator is permitted) */}
            {isSimulatorAllowed && !cart.is_free_checkout && (
              <div className="p-4 rounded-xl border border-primary/20 bg-primary/5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                  <Sparkles className="w-3.5 h-3.5" />
                  QA Payment Simulator
                </div>
                <label className="block text-xs font-medium text-muted-foreground">
                  Select outcome scenario:
                </label>
                <select
                  value={selectedScenario}
                  onChange={(e) => setSelectedScenario(e.target.value as SimulatedPaymentScenario)}
                  className="w-full text-xs rounded-lg border border-border bg-background p-2 font-medium"
                >
                  <option value="success">Success (Authorize & Fulfill Entitlement)</option>
                  <option value="decline">Card Decline (Insufficient Funds)</option>
                  <option value="user_cancel">User Cancelled Checkout</option>
                  <option value="timeout">Gateway Timeout / Expiry</option>
                </select>
              </div>
            )}

            {/* Production Gateway Notice */}
            {!isSimulatorAllowed && !cart.is_free_checkout && (
              <div className="p-3.5 rounded-xl border border-muted bg-muted/40 text-xs text-muted-foreground leading-relaxed">
                Commercial payment gateways are currently in activation. Paid checkout will become available upon live gateway launch.
              </div>
            )}

            <Button
              variant="default"
              size="lg"
              onClick={handleCheckout}
              disabled={isCheckingOut || hasBlockingIssues || (!isSimulatorAllowed && !cart.is_free_checkout)}
              className="w-full rounded-xl font-bold gap-2 text-base shadow-md hover:shadow-lg"
            >
              {isCheckingOut ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Processing...
                </>
              ) : cart.is_free_checkout ? (
                <>
                  Complete Free Enrollment
                  <ArrowRight className="w-4 h-4" />
                </>
              ) : (
                <>
                  {isSimulatorAllowed ? `Simulate Payment ($${cart.total_amount.toFixed(2)})` : 'Gateway Required for Paid Cart'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </Button>

            <p className="text-[11px] text-center text-muted-foreground">
              By checking out, you gain perpetual access to course learning materials and verifiable digital certificates.
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
