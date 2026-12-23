'use client'

import React, { useRef } from 'react'
import { CalendarDays, Check } from 'lucide-react'

import { MediaType } from '@/types/media'
import { ItemType } from '@/types/movie-result'
import { trackMediaCardClicked } from '@/lib/analytics'
import { getMediaReleaseDate, getMediaTitle } from '@/lib/media'
import { cn, dateFormatter, getPosterImageURL, itemRedirect } from '@/lib/utils'
import { useCompletedMedia } from '@/hooks/use-completed-media'
import { useHasHoverPointer } from '@/hooks/use-device-tier'
import { useMounted } from '@/hooks/use-mounted'
import { useTilt } from '@/hooks/use-tilt'
import { chipVariants } from '@/components/ui/chip'
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card'
import { BlurredImage } from '@/components/blurred-image'
import { SpriteIcon } from '@/components/icon-sprite'
import { MediaLink } from '@/components/media/media-link'
import { MediaPosterFallback } from '@/components/media/media-poster-fallback'
import { ScoreChip } from '@/components/media/score-chip'
import { NewBadgeWhenRecent } from '@/components/new-badge-when-recent'

interface CardProps {
  item: MediaType
  itemType?: ItemType
  isTruncateOverview?: boolean
  posterSizes?: string
  /** First cards of a rail: prefetch in view, not only on intent. */
  eager?: boolean
  /** The poster is on the first screen: fetch it now, ahead of the rest. */
  posterPriority?: boolean
}

// The card's visual frame, shared by both branches below so the touch card and
// the hover card cannot drift apart. The hover lift is CSS (`.card-lift`,
// styles/globals.css) so the component needs no motion runtime at all.
const CARD_FRAME =
  'card-lift group-hover/card:ring-primary/60 relative cursor-pointer rounded-lg shadow-lg ring-1 ring-transparent group-hover/card:shadow-2xl group-hover/card:shadow-[0_0_40px_rgba(99,102,241,0.25)]'

const CardComponent = ({
  item,
  itemType = 'movie',
  isTruncateOverview = true,
  posterSizes,
  eager,
  posterPriority = false,
}: CardProps) => {
  const title = getMediaTitle(item)
  const releaseDate = getMediaReleaseDate(item)
  const year = releaseDate?.slice(0, 4)
  const overview = item?.overview ?? ''
  // Read-only "watched" indicator. localStorage is client-only, so gate on mount
  // to stay hydration-safe (matches NewBadgeWhenRecent). Only movies carry a
  // title-level completed flag; series completion is tracked per-episode.
  const isMounted = useMounted()
  const { isMovieCompleted } = useCompletedMedia()
  const watched = isMounted && itemType === 'movie' && isMovieCompleted(item.id)

  // The JS-COMPONENT half of the hover is gated on this, and it is a MOUNT gate,
  // not a visibility one: the framer spring and the Radix HoverCard. Those were
  // once rendered everywhere and hidden with CSS on touch, which still builds a
  // Radix HoverCard and still creates a framer motion component per card. The
  // homepage mounts 72 of them. Measured on a 393px viewport at 6x CPU throttle
  // it spent 7-8s in long tasks while scrolling itself was nearly free, so the
  // cost is mounting, and the only real fix is to not mount. A phone loses
  // nothing: it cannot hover, so neither could ever run.
  //
  // What is NOT gated on it any more is the CSS half — the scrim, the play
  // badge, the rating strip, the poster zoom, the ring and the shadow. Those are
  // opacity/transform rules Tailwind already scopes to `@media (hover:hover)`,
  // so they cost a touch device nothing at runtime, and gating them on a
  // post-hydration state meant a desktop had NO hover response at all until the
  // client bundle had landed. That is what "the hover is gone" was.
  const hasHover = useHasHoverPointer()
  const tiltRef = useRef<HTMLDivElement>(null)
  useTilt(tiltRef, 4, hasHover)

  const href = `${itemRedirect(itemType)}/${item.id}`

  const frame = (
    <>
      <NewBadgeWhenRecent date={releaseDate} />
      {watched && (
        <span
          className={cn(
            chipVariants({ variant: 'success' }),
            'pointer-events-none absolute top-2 right-2 z-10 grid size-6 place-items-center p-0'
          )}
          aria-label="Watched"
          title="Watched"
        >
          <Check className="size-3.5" strokeWidth={3} aria-hidden />
        </span>
      )}
      {item?.poster_path ? (
        <BlurredImage
          src={`${getPosterImageURL(item.poster_path)}`}
          alt={title ?? 'Poster'}
          width={250}
          height={375}
          sizes={posterSizes}
          loading={posterPriority ? 'eager' : 'lazy'}
          fetchPriority={posterPriority ? 'high' : 'auto'}
          className="rounded-lg object-cover transition-transform duration-500 ease-out group-hover/card:scale-105"
        />
      ) : (
        <MediaPosterFallback
          itemType={itemType}
          title={title}
          className="w-[250px] max-w-full"
        />
      )}

      {/* The pure-CSS half of the hover: scrim, play affordance, and the
          rating/year strip. Rendered unconditionally and ON PURPOSE — every one
          of these is opacity-0 until `group-hover/card`, and Tailwind emits that
          variant inside `@media (hover:hover)`, so a touch device can never light
          them up however long a finger rests on a poster. Gating them on the
          `hasHover` MOUNT (as this did) meant desktop had no hover at all until
          React had downloaded, parsed and hydrated — which is most of the reason
          the hover looked "removed": on a slow load you hover a poster for a
          second or two and nothing happens. CSS does not wait for hydration.
          What stays behind the mount gate below is the genuinely expensive
          machinery — the framer spring and the Radix HoverCard — which is what
          the mobile measurement in 9e89605 was actually about. */}
      {/* Hover scrim + play affordance. */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-black/35 opacity-0 transition-opacity duration-500 ease-out group-hover/card:opacity-100">
        <span className="grid size-12 translate-y-1 place-items-center rounded-full bg-primary-fill/90 text-primary-foreground shadow-lg transition-transform duration-300 group-hover/card:translate-y-0">
          {/* Sprite, not lucide: one per card in every rail and grid. */}
          <SpriteIcon name="play" className="size-5 translate-x-0.5" />
        </span>
      </div>

      {/* Bottom gradient with rating + year for at-a-glance context */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 rounded-b-lg bg-linear-to-t from-black/85 to-transparent px-3 pt-8 pb-2.5 text-[11px] font-medium text-white opacity-0 transition-opacity duration-500 ease-out group-hover/card:opacity-100">
        <ScoreChip voteAverage={item.vote_average} size="sm" />
        {year && <span className="text-white/60">· {year}</span>}
      </div>
    </>
  )

  const cardLink = (
    <MediaLink
      href={href}
      art={item}
      eager={eager}
      // Block-level so the poster's `w-full` resolves against the grid track
      // / rail item width instead of an inline <a>'s shrink-to-fit box.
      className="block w-full rounded-lg"
      onClick={() =>
        trackMediaCardClicked({
          media_id: item.id,
          media_type: itemType === 'tv' ? 'tv' : 'movie',
          title,
          source: 'card',
        })
      }
    >
      {/* No `pointer-events` branch here any more, and that is the fix, not a
          simplification: `pointer-events: none` also switches off `:hover`
          matching, so the whole CSS half of the hover was dead on the first
          render — i.e. until hydration flipped `hasHover`. Sticky hover on touch
          was the reason it existed, and `@media (hover:hover)` (which Tailwind
          already wraps every `group-hover/card:` rule in) does that job without
          costing desktop its hover. */}
      <div className="group/card">
        {/* Hover lift+scale in CSS (`.card-lift`, styles/globals.css): the
            spring-sampled curve keeps the warm stiffness 200 / damping 21 /
            mass 1 feel (scale 1.05, y -10), and the lift now responds on
            hover before hydration instead of waiting for the client bundle.
            No framer motion component per card — the old static import kept
            the whole framer runtime in the shared chunk of every list,
            person, collection and year page. The CSS transition starts from
            the current computed transform, so hovering out mid-lift still
            settles from where it is.
            No `will-change`: it kept every card on the page (100+ on the
            homepage) permanently promoted to its own GPU layer for a hover
            that touches one at a time. The browser promotes the hovered card
            itself the moment the transition starts. */}
        <div className={cn(CARD_FRAME, hasHover && 'card-gradient-border')}>
          {/* The tilt lives on its own layer: the lift owns translate/scale,
              and the tilt writes `transform` on this inner box. */}
          <div
            ref={tiltRef}
            className="relative rounded-lg transition-transform duration-200 ease-out"
          >
            {frame}
          </div>
        </div>
      </div>
    </MediaLink>
  )

  // Touch stops here. Everything past this point is hover-only machinery.
  if (!hasHover) return cardLink

  return (
    <HoverCard>
      <HoverCardTrigger asChild>{cardLink}</HoverCardTrigger>
      <HoverCardContent className="hidden w-80 md:block" side="right">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            {/* Not a heading. This is the hover preview, it exists only while
                a pointer is on the poster, and an <h4> here was the only
                heading a browse page had — so its outline read h1 then h4,
                with nothing in between and nothing there at all until you
                hovered. */}
            <p className="text-sm leading-tight font-semibold">
              {title}
              {year ? ` (${year})` : ''}
            </p>
            {/* The chip that sits in front of a reader has room to say which
                source the number came from; the hover one does not, and carries it
                in its accessible name instead. */}
            <ScoreChip voteAverage={item.vote_average} size="md" showSource />
          </div>
          {overview && (
            <p className="text-sm text-muted-foreground">
              {isTruncateOverview && overview.length > 150
                ? `${overview.slice(0, 150)}…`
                : overview.slice(0, 400)}
            </p>
          )}
          <div className="flex items-center pt-1 text-xs text-muted-foreground">
            <CalendarDays className="mr-2 size-4 opacity-70" />
            {dateFormatter(releaseDate ?? '', true)}
          </div>
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}

// Homepage and browse/genre grids mount 100+ Cards. Memoize so a parent
// re-render (infinite-scroll fetch, a completion-store update, filter change)
// only re-renders the cards whose props actually changed, not the whole grid.
export const Card = React.memo(CardComponent)
