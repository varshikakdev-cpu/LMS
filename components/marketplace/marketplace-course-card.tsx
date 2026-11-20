import Link from 'next/link'
import Image from 'next/image'
import { Clock, BookOpen, User, PlayCircle, Star } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import type { MarketplaceListing } from '@/lib/marketplace/types'

interface MarketplaceCourseCardProps {
  listing: MarketplaceListing
}

export function MarketplaceCourseCard({ listing }: MarketplaceCourseCardProps) {
  const durationHours = Math.round((listing.estimated_duration_minutes || 0) / 60)
  const durationLabel = durationHours > 0 ? `${durationHours}h` : `${listing.estimated_duration_minutes || 0}m`

  const levelLabels: Record<string, string> = {
    all_levels: 'All Levels',
    beginner: 'Beginner',
    intermediate: 'Intermediate',
    advanced: 'Advanced',
  }

  const levelColor: Record<string, string> = {
    all_levels: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
    beginner: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    intermediate: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    advanced: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
  }

  const courseUrl = `/courses/${listing.slug}`

  return (
    <Card className="group overflow-hidden flex flex-col h-full border border-border/60 bg-card hover:border-primary/40 hover:shadow-lg transition-all duration-300">
      <Link href={courseUrl} className="block relative aspect-video overflow-hidden bg-muted">
        {listing.thumbnail_url ? (
          <Image
            src={listing.thumbnail_url}
            alt={listing.title}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-300"
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            unoptimized
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/15 to-primary/5">
            <BookOpen className="w-12 h-12 text-primary/40" />
          </div>
        )}

        {/* Level badge */}
        <span
          className={`absolute top-3 left-3 text-xs font-semibold px-2.5 py-1 rounded-full backdrop-blur-md ${
            levelColor[listing.level] || levelColor.all_levels
          }`}
        >
          {levelLabels[listing.level] || 'All Levels'}
        </span>

        {/* Preview badge */}
        {listing.preview_lesson_count > 0 && (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 text-[11px] font-medium bg-background/90 text-foreground px-2 py-0.5 rounded-full shadow-sm backdrop-blur-md">
            <PlayCircle className="w-3.5 h-3.5 text-primary" />
            Free Preview
          </span>
        )}
      </Link>

      <CardContent className="p-5 flex-1 flex flex-col justify-between">
        <div>
          {/* Institution / Publisher info */}
          <div className="flex items-center gap-2 mb-2.5 text-xs text-muted-foreground">
            {listing.publisher_logo_url ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={listing.publisher_logo_url}
                alt={listing.publisher_name}
                className="w-4 h-4 rounded-full object-cover"
              />
            ) : (
              <div className="w-4 h-4 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-bold text-primary">
                {listing.publisher_name[0]?.toUpperCase()}
              </div>
            )}
            <span className="font-medium truncate">{listing.publisher_name}</span>
          </div>

          {/* Title */}
          <Link href={courseUrl} className="group-hover:text-primary transition-colors">
            <h3 className="font-bold text-base leading-snug line-clamp-2 text-foreground mb-2">
              {listing.title}
            </h3>
          </Link>

          {/* Short description */}
          {listing.short_description && (
            <p className="text-xs text-muted-foreground line-clamp-2 mb-3">
              {listing.short_description}
            </p>
          )}

          {/* Instructor info */}
          {listing.author_name && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-3">
              <User className="w-3.5 h-3.5" />
              <span>{listing.author_name}</span>
            </div>
          )}
        </div>

        <div>
          {/* Meta bar: Duration, Lessons, Real Ratings */}
          <div className="pt-3 border-t border-border/40 flex items-center justify-between text-xs text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {durationLabel}
              </span>
              <span className="inline-flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5" />
                {listing.published_lesson_count} lessons
              </span>
            </div>

            {/* Real ratings only - strict anti-fabrication */}
            {listing.rating_avg && listing.rating_count > 0 ? (
              <div className="flex items-center gap-1 text-amber-500 font-semibold">
                <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                <span>{listing.rating_avg.toFixed(1)}</span>
                <span className="text-[10px] text-muted-foreground font-normal">
                  ({listing.rating_count})
                </span>
              </div>
            ) : (
              <span className="text-[11px] font-medium text-primary">
                {listing.is_free ? 'Free' : `$${(listing.price_cents / 100).toFixed(2)}`}
              </span>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
