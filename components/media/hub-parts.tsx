import React from 'react'
import Link from 'next/link'

import type { MediaResponse } from '@/types/media'
import { cn } from '@/lib/utils'
import { chipVariants } from '@/components/ui/chip'
import { Card } from '@/components/card'

// What the genre, year and country hubs share: the sibling row that keeps a set
// of hubs off the orphan pile, and the poster grid under it.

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

export const PosterGrid = ({
  items,
  mediaType,
}: {
  items: MediaResponse['results']
  mediaType: 'movie' | 'tv'
}) => (
  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
    {items.map((item) => (
      <div key={item.id} className="group/card">
        <Card item={item} itemType={mediaType} />
      </div>
    ))}
  </div>
)
