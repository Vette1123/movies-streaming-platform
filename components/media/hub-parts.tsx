import React from 'react'
import Link from 'next/link'

import type { MediaResponse } from '@/types/media'
import { RAIL_TRACK_CLASS } from '@/lib/rail-scroll'
import { cn } from '@/lib/utils'
import { chipVariants } from '@/components/ui/chip'
import { Card } from '@/components/card'

// What the genre, year and country hubs share: the sibling row that keeps a set
// of hubs off the orphan pile, and the titled poster grids under it.

export interface HubSibling {
  href: string
  label: string
  isCurrent: boolean
}

/** Every page of a hub set, linked from each one of them. */
export const HubSiblingNav = ({
  label,
  siblings,
}: {
  label: string
  siblings: HubSibling[]
}) => (
  <nav aria-label={label} className="mb-8 flex flex-wrap gap-2">
    {siblings.map((sibling) => (
      <Link
        key={sibling.href}
        href={sibling.href}
        aria-current={sibling.isCurrent ? 'page' : undefined}
        className={cn(
          chipVariants({
            variant: sibling.isCurrent ? 'primary' : 'neutral',
            interactive: sibling.isCurrent ? 'current' : 'subtle',
          }),
          'text-sm'
        )}
      >
        {sibling.label}
      </Link>
    ))}
  </nav>
)

interface PosterGridProps {
  items: MediaResponse['results']
  mediaType: 'movie' | 'tv'
  /** One swipeable row below `lg`, for a grid with another list under it. */
  swipe?: boolean
}

// Runs to the screen edges, past the container's own padding, so a cut poster
// reads as "swipe". The vertical padding is room for the hover lift: a scroll box
// clips both axes. From `lg` it takes the columns of the DiscoverGrid under it.
const SWIPE_ROW = `${RAIL_TRACK_CLASS} no-scrollbar -mx-5 -my-4 scroll-px-5 gap-4 px-5 py-4 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:m-0 lg:grid lg:grid-cols-5 lg:gap-6 lg:overflow-visible lg:p-0`

export const PosterGrid = ({ items, mediaType, swipe }: PosterGridProps) => (
  <div
    className={cn(
      swipe
        ? SWIPE_ROW
        : 'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'
    )}
  >
    {items.map((item) => (
      <div
        key={item.id}
        className={cn(
          'group/card',
          swipe && 'w-36 shrink-0 snap-start sm:w-44 lg:w-auto'
        )}
      >
        <Card item={item} itemType={mediaType} />
      </div>
    ))}
  </div>
)

export const HubHeading = ({ id, title }: { id: string; title: string }) => (
  <h2 id={id} className="mb-4 text-xl font-semibold lg:text-2xl">
    {title}
  </h2>
)

/** A titled poster grid, or nothing when TMDB had no titles for it. */
export const HubSection = ({
  id,
  title,
  ...grid
}: PosterGridProps & { id: string; title: string }) =>
  grid.items.length === 0 ? null : (
    <section aria-labelledby={id} className="mb-12">
      <HubHeading id={id} title={title} />
      <PosterGrid {...grid} />
    </section>
  )
