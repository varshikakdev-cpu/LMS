'use client'

import Link from 'next/link'
import { CheckCircle2, BookOpen, ArrowRight, Building2, Sparkles } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { MarketplaceOrder } from '@/lib/marketplace/types'

interface CheckoutSuccessViewProps {
  order: MarketplaceOrder
}

export function CheckoutSuccessView({ order }: CheckoutSuccessViewProps) {
  return (
    <div className="container mx-auto max-w-3xl px-4 sm:px-6 py-16">
      <div className="text-center space-y-4 mb-10">
        <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center border border-emerald-500/30">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5" />
          Enrollment Authoritatively Confirmed
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
          Welcome to your new courses!
        </h1>
        <p className="text-sm text-muted-foreground max-w-md mx-auto">
          Your entitlement has been issued. You now have full access to course curriculum, interactive coding labs, and verifiable badges.
        </p>
      </div>

      <Card className="border border-border bg-card rounded-2xl overflow-hidden shadow-sm mb-8">
        <div className="px-6 py-4 bg-muted/40 border-b flex flex-wrap items-center justify-between text-xs gap-2">
          <div>
            <span className="text-muted-foreground">Order Reference: </span>
            <span className="font-mono font-bold text-foreground">{order.order_number}</span>
          </div>
          <div className="font-medium text-muted-foreground">
            Total: ${order.total_amount.toFixed(2)} {order.currency}
          </div>
        </div>

        <CardContent className="p-6 space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
            Enrolled Courses ({order.items?.length || 0})
          </h2>

          <div className="divide-y divide-border border rounded-xl overflow-hidden">
            {order.items?.map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-background"
              >
                <div className="space-y-1">
                  <h3 className="font-bold text-base text-foreground leading-snug">
                    {item.course_title}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Building2 className="w-3.5 h-3.5" />
                    <span>{item.seller_name}</span>
                    <span>&bull;</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Active Entitlement
                    </span>
                  </div>
                </div>

                <Link
                  href="/dashboard/student/courses"
                  className={cn(
                    buttonVariants({ size: 'sm' }),
                    'rounded-lg font-semibold gap-1.5 shrink-0'
                  )}
                >
                  <BookOpen className="w-4 h-4" />
                  Start Learning
                </Link>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        <Link
          href="/dashboard/student/courses"
          className={cn(
            buttonVariants({ size: 'lg' }),
            'w-full sm:w-auto rounded-xl font-bold gap-2'
          )}
        >
          Go to Student Dashboard
          <ArrowRight className="w-4 h-4" />
        </Link>
        <Link
          href="/courses"
          className={cn(
            buttonVariants({ variant: 'outline', size: 'lg' }),
            'w-full sm:w-auto rounded-xl font-semibold'
          )}
        >
          Explore More Courses
        </Link>
      </div>
    </div>
  )
}
