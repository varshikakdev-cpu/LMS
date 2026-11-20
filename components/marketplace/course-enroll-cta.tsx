'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ShoppingCart, ArrowRight, CheckCircle2, Loader2 } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface CourseEnrollCtaProps {
  listingId: string
  isFree: boolean
  priceFormatted: string
  initialIsEnrolled?: boolean
}

export function CourseEnrollCta({
  listingId,
  isFree,
  priceFormatted,
  initialIsEnrolled = false,
}: CourseEnrollCtaProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [addedToCart, setAddedToCart] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleAddToCart = async () => {
    setLoading(true)
    setErrorMsg(null)

    try {
      const res = await fetch('/api/marketplace/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId }),
      })

      const data = await res.json()

      if (!res.ok) {
        if (res.status === 401) {
          router.push(`/auth/login?next=/cart`)
          return
        }
        if (data.error?.includes('ALREADY_OWNED')) {
          setErrorMsg('You are already enrolled in this course.')
          return
        }
        if (data.error?.includes('DUPLICATE_ITEM')) {
          setAddedToCart(true)
          return
        }
        setErrorMsg(data.error || 'Failed to add course to cart.')
      } else {
        setAddedToCart(true)
      }
    } catch {
      setErrorMsg('Failed to add to cart. Please retry.')
    } finally {
      setLoading(false)
    }
  }

  const handleInstantEnroll = async () => {
    setLoading(true)
    setErrorMsg(null)

    try {
      // 1. Add to cart
      const cartRes = await fetch('/api/marketplace/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId }),
      })

      if (!cartRes.ok && cartRes.status === 401) {
        router.push('/auth/login?next=/cart')
        return
      }

      // 2. Redirect to cart for checkout
      router.push('/cart')
    } catch {
      router.push('/cart')
    } finally {
      setLoading(false)
    }
  }

  if (initialIsEnrolled) {
    return (
      <Link
        href="/dashboard/student/courses"
        className={cn(
          buttonVariants({ size: 'lg' }),
          'w-full text-base font-bold rounded-xl gap-2 shadow-md bg-emerald-600 hover:bg-emerald-700'
        )}
      >
        <CheckCircle2 className="w-5 h-5" />
        Already Enrolled &bull; Go to Classroom
      </Link>
    )
  }

  return (
    <div className="space-y-3">
      {errorMsg && (
        <div className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs">
          {errorMsg}
        </div>
      )}

      {addedToCart ? (
        <Link
          href="/cart"
          className={cn(
            buttonVariants({ size: 'lg' }),
            'w-full text-base font-bold rounded-xl gap-2 shadow-md bg-primary hover:bg-primary/90'
          )}
        >
          <ShoppingCart className="w-5 h-5" />
          View in Cart &bull; Proceed
          <ArrowRight className="w-4 h-4" />
        </Link>
      ) : isFree ? (
        <Button
          size="lg"
          onClick={handleInstantEnroll}
          disabled={loading}
          className="w-full text-base font-bold rounded-xl gap-2 shadow-md hover:shadow-lg bg-emerald-600 hover:bg-emerald-700"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <>
              Enroll for Free
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </Button>
      ) : (
        <div className="space-y-2">
          <Button
            size="lg"
            onClick={handleAddToCart}
            disabled={loading}
            className="w-full text-base font-bold rounded-xl gap-2 shadow-md hover:shadow-lg"
          >
            {loading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                <ShoppingCart className="w-5 h-5" />
                Add to Cart &bull; {priceFormatted}
              </>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleInstantEnroll}
            disabled={loading}
            className="w-full text-xs font-semibold rounded-lg"
          >
            Direct Checkout
          </Button>
        </div>
      )}
    </div>
  )
}
