'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  CheckCircle2,
  Search,
  Eye,
  Building2,
  User,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
} from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { AdminModerationDialog } from './admin-moderation-dialog'
import type { MarketplaceListing } from '@/lib/marketplace/types'

interface AdminModerationDeskProps {
  initialListings: MarketplaceListing[]
  initialCounts: {
    pending: number
    under_review: number
    changes_requested: number
    approved: number
    suspended: number
    rejected: number
  }
  currentUserId: string
}

const FILTER_TABS = [
  { id: 'pending_all', label: 'Needs Action' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'under_review', label: 'Under Review' },
  { id: 'changes_requested', label: 'Changes Requested' },
  { id: 'approved', label: 'Approved' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'all', label: 'All Listings' },
] as const

export function AdminModerationDesk({
  initialListings,
  initialCounts,
  currentUserId,
}: AdminModerationDeskProps) {
  const router = useRouter()
  const [selectedStatus, setSelectedStatus] = useState<string>('pending_all')
  const [searchQuery, setSearchQuery] = useState('')
  const [activeListing, setActiveListing] = useState<MarketplaceListing | null>(null)
  const [isDialogOpen, setIsDialogOpen] = useState(false)

  // Filter listings based on tab and search
  const filteredListings = initialListings.filter(item => {
    // Status filter
    if (selectedStatus === 'pending_all') {
      if (!['submitted', 'pending_review', 'under_review'].includes(item.status)) return false
    } else if (selectedStatus !== 'all') {
      if (item.status !== selectedStatus) return false
    }

    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      const titleMatch = item.title.toLowerCase().includes(q)
      const publisherMatch = item.publisher_name.toLowerCase().includes(q)
      const authorMatch = (item.author_name || '').toLowerCase().includes(q)
      if (!titleMatch && !publisherMatch && !authorMatch) return false
    }

    return true
  })

  const handleOpenReview = (listing: MarketplaceListing) => {
    setActiveListing(listing)
    setIsDialogOpen(true)
  }

  const handleActionComplete = () => {
    router.refresh()
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto py-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Badge className="bg-primary/10 text-primary border-primary/20 text-xs px-2.5 py-0.5 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5 mr-1" />
              Platform Moderation
            </Badge>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight">Marketplace Moderation Desk</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review, evaluate, and moderate cross-tenant course listings submitted for global distribution.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => router.refresh()}
          className="gap-2 shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Queue
        </Button>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="p-4 border-border shadow-xs">
          <span className="text-xs font-medium text-muted-foreground">Pending Queue</span>
          <p className="text-2xl font-bold text-amber-500 mt-1">{initialCounts.pending}</p>
        </Card>
        <Card className="p-4 border-border shadow-xs">
          <span className="text-xs font-medium text-muted-foreground">Under Review</span>
          <p className="text-2xl font-bold text-blue-500 mt-1">{initialCounts.under_review}</p>
        </Card>
        <Card className="p-4 border-border shadow-xs">
          <span className="text-xs font-medium text-muted-foreground">Changes Req.</span>
          <p className="text-2xl font-bold text-orange-500 mt-1">{initialCounts.changes_requested}</p>
        </Card>
        <Card className="p-4 border-border shadow-xs">
          <span className="text-xs font-medium text-muted-foreground">Approved Live</span>
          <p className="text-2xl font-bold text-emerald-500 mt-1">{initialCounts.approved}</p>
        </Card>
        <Card className="p-4 border-border shadow-xs">
          <span className="text-xs font-medium text-muted-foreground">Suspended</span>
          <p className="text-2xl font-bold text-destructive mt-1">{initialCounts.suspended}</p>
        </Card>
        <Card className="p-4 border-border shadow-xs">
          <span className="text-xs font-medium text-muted-foreground">Rejected</span>
          <p className="text-2xl font-bold text-muted-foreground mt-1">{initialCounts.rejected}</p>
        </Card>
      </div>

      {/* Filter and Search Bar */}
      <Card className="p-4 border-border shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Status Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
            {FILTER_TABS.map(tab => (
              <Button
                key={tab.id}
                variant={selectedStatus === tab.id ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setSelectedStatus(tab.id)}
                className="text-xs rounded-lg shrink-0 h-8 font-medium"
              >
                {tab.label}
              </Button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Filter by course, academy, or author..."
              className="pl-9 text-xs h-8"
            />
          </div>
        </div>
      </Card>

      {/* Queue List */}
      {filteredListings.length > 0 ? (
        <div className="space-y-3">
          {filteredListings.map(item => (
            <Card
              key={item.listing_id}
              className="p-5 border-border shadow-xs hover:border-primary/30 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    v{item.version}
                  </Badge>
                  <Badge
                    className={`text-[10px] font-semibold uppercase tracking-wider ${
                      item.status === 'approved'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                        : item.status === 'submitted' || item.status === 'pending_review'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
                        : item.status === 'under_review'
                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30'
                        : item.status === 'changes_requested'
                        ? 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {item.status.replace('_', ' ')}
                  </Badge>
                  {item.quality_score && (
                    <span className="text-xs text-muted-foreground font-mono">
                      Quality: {Math.round(item.quality_score * 100)}%
                    </span>
                  )}
                </div>

                <h3 className="text-base font-bold text-foreground truncate">{item.title}</h3>

                <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1 font-medium text-foreground">
                    <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                    {item.publisher_name}
                  </span>
                  <span className="flex items-center gap-1">
                    <User className="w-3.5 h-3.5" />
                    {item.author_name}
                  </span>
                  <span>{item.published_lesson_count} lessons ({item.preview_lesson_count} preview)</span>
                  <span>Price: {item.is_free ? 'Free' : `$${(item.price_cents / 100).toFixed(2)}`}</span>
                  {item.submitted_at && (
                    <span>Submitted: {new Date(item.submitted_at).toLocaleDateString()}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {item.status === 'approved' && (
                  <Link
                    href={`/courses/${item.slug}`}
                    target="_blank"
                    className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'text-xs gap-1')}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    View Live
                  </Link>
                )}

                <Button
                  size="sm"
                  onClick={() => handleOpenReview(item)}
                  className="font-semibold text-xs gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Review & Moderate
                </Button>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="py-16 text-center border-dashed">
          <CardContent className="space-y-3">
            <CheckCircle2 className="w-10 h-10 text-muted-foreground/40 mx-auto" />
            <h3 className="text-lg font-bold text-foreground">No listings match this filter</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              There are currently no course submissions matching the selected status or query.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Moderation Review Modal */}
      <AdminModerationDialog
        listing={activeListing}
        currentUserId={currentUserId}
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        onActionComplete={handleActionComplete}
      />
    </div>
  )
}
