'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface MarketplacePaginationProps {
  currentPage: number
  totalPages: number
}

export function MarketplacePagination({ currentPage, totalPages }: MarketplacePaginationProps) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  if (totalPages <= 1) return null

  const createPageUrl = (pageNumber: number) => {
    const params = new URLSearchParams(searchParams?.toString() || '')
    params.set('page', String(pageNumber))
    return `${pathname}?${params.toString()}`
  }

  return (
    <nav className="flex items-center justify-center gap-2 mt-12 mb-8" aria-label="Pagination">
      {currentPage > 1 ? (
        <Link
          href={createPageUrl(currentPage - 1)}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1 rounded-xl')}
        >
          <ChevronLeft className="w-4 h-4" />
          Previous
        </Link>
      ) : (
        <Button variant="outline" size="sm" disabled className="gap-1 rounded-xl opacity-50">
          <ChevronLeft className="w-4 h-4" />
          Previous
        </Button>
      )}

      <div className="flex items-center gap-1 px-3 text-xs font-semibold text-muted-foreground">
        Page {currentPage} of {totalPages}
      </div>

      {currentPage < totalPages ? (
        <Link
          href={createPageUrl(currentPage + 1)}
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1 rounded-xl')}
        >
          Next
          <ChevronRight className="w-4 h-4" />
        </Link>
      ) : (
        <Button variant="outline" size="sm" disabled className="gap-1 rounded-xl opacity-50">
          Next
          <ChevronRight className="w-4 h-4" />
        </Button>
      )}
    </nav>
  )
}
