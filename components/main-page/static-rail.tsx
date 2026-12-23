import React from 'react'
import Link from 'next/link'
import { Clapperboard } from 'lucide-react'

import { MediaType } from '@/types/media'
import { ItemType } from '@/types/movie-result'
import { RAIL_POSTER_SIZES } from '@/lib/image-sizes'
import { getMediaTitle } from '@/lib/media'
import {
  RAIL_TRACK_CLASS,
  railEntranceDelay,
  staticRailCard,
} from '@/lib/rail-scroll'
import { cn, getPosterImageURL, itemRedirect } from '@/lib/utils'
import { isEagerCard } from '@/hooks/use-prefetch-intent'
import { BlurredImage } from '@/components/blurred-image'
import { MediaLink } from '@/components/media/media-link'
import { MediaPosterFallback } from '@/components/media/media-poster-fallback'
import { SeeAllLink } from '@/components/see-all-link'

const RailPoster = ({ path, title }: { path: string; title: string }) => (
  <BlurredImage
    src={getPosterImageURL(path)}
    alt={title}
    width={250}
    height={375}
    sizes={RAIL_POSTER_SIZES}
    loading="lazy"
    className="rounded-lg object-cover"
  />
)

interface StaticRailProps {
  title: string
  items: MediaType[]
  itemType?: ItemType
  /** Mounted by Back: already seen, so nothing enters and nothing is missing. */
  rebuilt?: boolean
}

/**
 * Zero-interactivity twin of <List>. Same outer <nav>, heading, gutter, poster
 * dimensions and native scroll container — but plain <a>/<Image> posters with no
 * framer heading, no radix HoverCard, no drag handlers, no arrow chrome. It is
 * what the server renders (and what the client renders on first paint) for a
 * below-fold rail, so the SSR HTML keeps every poster link + alt text (SEO) and
 * reserves the exact box (CLS), while none of List's per-card client machinery
 * hydrates until <LazyRail> swaps the real List in near the viewport.
 *
 * Poster URLs go through the same getPosterImageURL + next/image path as Card,
 * so the swap is a cache hit with no reflash. Kept visually identical to List's
 * resting state (accent bar + title, "Explore All" is hover-only there anyway).
 */
export function StaticRail({
  title,
  items,
  itemType = 'movie',
  rebuilt = false,
}: StaticRailProps) {
  // The first scroll of the track (swipe, wheel, keys) renders every poster. A
  // rail swiped before the interactive List takes over (load + idle, seconds on
  // a phone) otherwise slides dark boxes into view. Same track element, so the
  // scroll position and the gesture are untouched; the images stay lazy.
  const [scrolled, setScrolled] = React.useState(false)
  const onTrackScroll = scrolled ? undefined : () => setScrolled(true)
  return (
    <nav className="cv-auto px-5 py-6 sm:p-8 lg:px-12 lg:py-10 xl:px-16 2xl:px-20">
      {/* Identical resting heading to components/list.tsx (title left, See all
          chip right) — this component renders before the interactive List
          hydrates, and any difference would jump at the swap. */}
      <div className="mb-4 flex items-center justify-between gap-4">
        <Link
          href={itemRedirect(itemType)}
          // Same two section routes as every other rail heading — see the note in
          // components/list.tsx. Deduped by the router, prerendered assets.
          className="flex w-fit min-w-0 items-center gap-2"
        >
          <h2 className="flex min-w-0 items-center gap-2.5 text-2xl font-bold tracking-tight">
            <span
              aria-hidden
              className="h-5 w-[3px] shrink-0 origin-center rounded-full bg-linear-to-b from-cyan-300 to-cyan-500 shadow-[0_0_8px_rgba(103,232,249,0.5)]"
            />
            <span className="truncate">{title}</span>
          </h2>
        </Link>
        <SeeAllLink href={itemRedirect(itemType)} label={title} />
      </div>

      {items.length === 0 && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-dashed border-border/60 px-4 py-6 text-sm text-muted-foreground"
        >
          <Clapperboard className="size-4 shrink-0 opacity-70" />
          Nothing to show here yet — check back soon.
        </div>
      )}

      {items.length > 0 && (
        <div
          data-rail={title}
          className={cn(RAIL_TRACK_CLASS, 'no-scrollbar -my-4 gap-6 py-4')}
          onScroll={onTrackScroll}
        >
          {items.map((item, index) => {
            const posterTitle = getMediaTitle(item) || 'Poster'
            const card = staticRailCard(index, rebuilt)
            return (
              <div
                key={item.id}
                className={cn(
                  'w-40 shrink-0 snap-start sm:w-[190px] lg:w-[230px] 2xl:w-[250px]',
                  card.entrance && 'animate-rise-in'
                )}
                style={card.entrance ? railEntranceDelay(index) : undefined}
              >
                <MediaLink
                  href={`${itemRedirect(itemType)}/${item.id}`}
                  art={item}
                  eager={isEagerCard(index)}
                  className="block w-full rounded-lg"
                >
                  {item?.poster_path ? (
                    // Same BlurredImage as Card, so below-fold posters get the
                    // identical reserved box + dark-crossfade reveal (and the swap
                    // to the interactive List is a same-URL cache hit, no reflash).
                    <div className="rounded-lg shadow-lg">
                      {card.poster || scrolled ? (
                        <RailPoster
                          path={item.poster_path}
                          title={posterTitle}
                        />
                      ) : (
                        <>
                          {/* Same box, and the link keeps its name for a
                              crawler and a screen reader. */}
                          <div
                            className={cn(
                              'aspect-2/3 w-full rounded-lg bg-slate-900',
                              card.widePoster && '2xl:hidden'
                            )}
                          >
                            <span className="sr-only">{posterTitle}</span>
                          </div>
                          {card.widePoster && (
                            // display:none below 2xl: a lazy image there is
                            // never fetched. See RAIL_WIDE_POSTER_COUNT.
                            <div className="hidden 2xl:block">
                              <RailPoster
                                path={item.poster_path}
                                title={posterTitle}
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <MediaPosterFallback
                      itemType={itemType}
                      title={posterTitle}
                      className="shadow-lg"
                    />
                  )}
                </MediaLink>
              </div>
            )
          })}
        </div>
      )}
    </nav>
  )
}
