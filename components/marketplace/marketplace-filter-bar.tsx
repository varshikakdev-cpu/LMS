'use client'

import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import type { MarketplaceCategoryCount, CourseLevel, MarketplaceSortOption } from '@/lib/marketplace/types'

interface MarketplaceFilterBarProps {
  categories: MarketplaceCategoryCount[]
  initialSearch?: string
  initialCategory?: string
  initialLevel?: string
  initialDuration?: string
  initialSort?: string
}

export function MarketplaceFilterBar({
  categories,
  initialSearch = '',
  initialCategory = 'all',
  initialLevel = 'all',
  initialDuration = 'all',
  initialSort = 'newest',
}: MarketplaceFilterBarProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const [searchTerm, setSearchTerm] = useState(initialSearch)
  const [selectedCategory, setSelectedCategory] = useState(initialCategory)
  const [selectedLevel, setSelectedLevel] = useState(initialLevel)
  const [selectedDuration, setSelectedDuration] = useState(initialDuration)
  const [selectedSort, setSelectedSort] = useState(initialSort)
  const [showFilters, setShowFilters] = useState(false)

  const updateFilters = (overrides: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams?.toString() || '')

    const newValues: Record<string, string | null> = {
      search: searchTerm.trim() || null,
      category: selectedCategory !== 'all' ? selectedCategory : null,
      level: selectedLevel !== 'all' ? selectedLevel : null,
      duration: selectedDuration !== 'all' ? selectedDuration : null,
      sort: selectedSort !== 'newest' ? selectedSort : null,
      page: null, // Reset to page 1 on filter change
      ...overrides,
    }

    for (const [key, val] of Object.entries(newValues)) {
      if (val === null || val === '' || val === 'all') {
        params.delete(key)
      } else {
        params.set(key, val)
      }
    }

    startTransition(() => {
      router.push(`${pathname}?${params.toString()}`)
    })
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    updateFilters({ search: searchTerm.trim() || null })
  }

  const clearAllFilters = () => {
    setSearchTerm('')
    setSelectedCategory('all')
    setSelectedLevel('all')
    setSelectedDuration('all')
    setSelectedSort('newest')
    startTransition(() => {
      router.push(pathname)
    })
  }

  const hasActiveFilters =
    searchTerm !== '' ||
    selectedCategory !== 'all' ||
    selectedLevel !== 'all' ||
    selectedDuration !== 'all' ||
    selectedSort !== 'newest'

  return (
    <div className="space-y-4 mb-8">
      {/* Top Search & Controls Row */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
        <form onSubmit={handleSearchSubmit} className="relative flex-1 w-full max-w-xl">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            id="marketplace-search-input"
            name="q"
            type="text"
            placeholder="Search courses, skills, topics, or institutions..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10 pr-24 h-11 bg-card border-border/80 focus-visible:ring-primary rounded-xl"
          />
          <Button
            type="submit"
            size="sm"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 px-3 rounded-lg"
            disabled={isPending}
          >
            {isPending ? 'Searching...' : 'Search'}
          </Button>
        </form>

        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
          {/* Sort Dropdown */}
          <select
            id="marketplace-sort-select"
            name="sort"
            value={selectedSort}
            onChange={(e) => {
              const sort = e.target.value as MarketplaceSortOption
              setSelectedSort(sort)
              updateFilters({ sort: sort !== 'newest' ? sort : null })
            }}
            className="h-10 px-3 text-xs font-medium rounded-xl border border-border bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            aria-label="Sort courses"
          >
            <option value="newest">Newest First</option>
            <option value="popular">Most Popular</option>
            <option value="duration_asc">Shortest Duration</option>
            <option value="duration_desc">Longest Duration</option>
            <option value="title_asc">Title (A-Z)</option>
          </select>

          {/* Toggle Mobile/Expanded Filters */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowFilters(!showFilters)}
            className={`h-10 px-3 gap-1.5 rounded-xl text-xs font-medium ${
              showFilters || hasActiveFilters ? 'border-primary text-primary' : ''
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Filters
            {hasActiveFilters && (
              <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block ml-0.5" />
            )}
          </Button>
        </div>
      </div>

      {/* Expanded Filter Panel */}
      {showFilters && (
        <div className="p-4 rounded-2xl border border-border bg-card/60 backdrop-blur-sm grid grid-cols-1 sm:grid-cols-3 gap-4 animate-in fade-in-50 duration-200">
          {/* Level Filter */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
              Difficulty Level
            </label>
            <select
              value={selectedLevel}
              onChange={(e) => {
                const lvl = e.target.value as CourseLevel | 'all'
                setSelectedLevel(lvl)
                updateFilters({ level: lvl !== 'all' ? lvl : null })
              }}
              className="w-full h-9 px-3 text-xs rounded-lg border border-border bg-background text-foreground focus:ring-1 focus:ring-primary"
            >
              <option value="all">All Difficulty Levels</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>

          {/* Duration Filter */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
              Duration
            </label>
            <select
              value={selectedDuration}
              onChange={(e) => {
                const dur = e.target.value
                setSelectedDuration(dur)
                updateFilters({ duration: dur !== 'all' ? dur : null })
              }}
              className="w-full h-9 px-3 text-xs rounded-lg border border-border bg-background text-foreground focus:ring-1 focus:ring-primary"
            >
              <option value="all">Any Duration</option>
              <option value="under_2h">Under 2 hours</option>
              <option value="2h_to_5h">2 to 5 hours</option>
              <option value="over_5h">Over 5 hours</option>
            </select>
          </div>

          {/* Category Filter */}
          <div>
            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
              Subject Area
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => {
                const cat = e.target.value
                setSelectedCategory(cat)
                updateFilters({ category: cat !== 'all' ? cat : null })
              }}
              className="w-full h-9 px-3 text-xs rounded-lg border border-border bg-background text-foreground focus:ring-1 focus:ring-primary"
            >
              <option value="all">All Subject Areas</option>
              {categories.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* Category Quick Pills */}
      {categories.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all')
              updateFilters({ category: null })
            }}
            className={`text-xs px-3.5 py-1.5 rounded-full font-medium whitespace-nowrap transition-colors ${
              selectedCategory === 'all'
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'bg-muted text-muted-foreground hover:bg-muted/80'
            }`}
          >
            All Courses
          </button>
          {categories.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => {
                const newCat = selectedCategory === c.name ? 'all' : c.name
                setSelectedCategory(newCat)
                updateFilters({ category: newCat !== 'all' ? newCat : null })
              }}
              className={`text-xs px-3.5 py-1.5 rounded-full font-medium whitespace-nowrap transition-colors ${
                selectedCategory === c.name
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              }`}
            >
              {c.name} <span className="opacity-70 text-[10px]">({c.count})</span>
            </button>
          ))}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full font-medium text-destructive hover:bg-destructive/10 whitespace-nowrap ml-auto"
            >
              <X className="w-3 h-3" />
              Reset Filters
            </button>
          )}
        </div>
      )}
    </div>
  )
}
