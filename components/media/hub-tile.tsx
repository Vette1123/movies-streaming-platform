import type { ReactNode } from 'react'
import Link from 'next/link'

import {
  HUB_PORTRAIT_SIZES,
  hubPortraitSrc,
  POSTER_QUALITY,
} from '@/lib/image-loader'
import { getPosterImageURL } from '@/lib/utils'
import { BlurredImage } from '@/components/blurred-image'

/** Wraps a run of tiles. Three across on a phone, eight on a wide screen. */
export const HUB_TILE_GRID =
  'grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8'

/**
 * One picture and its words on a page that lists hundreds of them: /people and
 * /collections.
 */
export const HubTile = ({
  href,
  name,
  image,
  fallback,
  children,
}: {
  href: string
  name: string
  image: string | null
  /** Drawn when there is no picture: an empty src requests a broken image. */
  fallback: ReactNode
  /** The words under the picture. */
  children: ReactNode
}) => (
  <Link href={href} className="group flex flex-col gap-2">
    <div className="relative aspect-2/3 w-full overflow-hidden rounded-lg shadow-md transition-transform duration-150 ease-out group-active:scale-[0.97] motion-reduce:transition-none">
      {image ? (
        <BlurredImage
          src={hubPortraitSrc(getPosterImageURL(image), POSTER_QUALITY)}
          alt={name}
          fill
          // A `fill` image normally gets all 13 of Next's widths, and over
          // ~800 tiles that srcset alone was 1.5 MB of the 2.9 MB page.
          // `hubPortrait` replaces it with a two-entry srcset (160w/320w) for
          // the ~150px tile; `unoptimized` keeps Next's srcset out so the two
          // don't both ship.
          hubPortrait
          sizes={HUB_PORTRAIT_SIZES}
          unoptimized
          quality={POSTER_QUALITY}
          className="object-cover transition-transform duration-300 ease-out group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
      ) : (
        fallback
      )}
    </div>
    {children}
  </Link>
)
