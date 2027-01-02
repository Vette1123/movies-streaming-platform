import React from 'react'
import { useRouter } from 'next/navigation'
import { Check, Eye, Play, Tv } from 'lucide-react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'

import { EpisodeDetails } from '@/types/episode'
import { unairedEpisodes, type AiringLabel } from '@/lib/airing'
import {
  trackEpisodeToggled,
  trackWatchHistoryAdded,
  trackWatchHistoryUpdated,
} from '@/lib/analytics'
import { retryWithCheck } from '@/lib/challenge-hop'
import { syncWatchStats } from '@/lib/person'
import {
  playbackKey,
  readPositionMap,
  resumeShare,
  type PlaybackPosition,
} from '@/lib/playback-positions'
import { noteReferralActivity } from '@/lib/referral-activity'
import { episodesShownAtFirst, seasonPlaceholder } from '@/lib/season-tabs'
import { startEpisode } from '@/lib/start-episode'
import { sayWhenItAirs } from '@/lib/unaired-toast'
import { cn, dateFormatter, getImageURL } from '@/lib/utils'
import { useAccount } from '@/hooks/use-account'
import { useCompletedMedia } from '@/hooks/use-completed-media'
import { useLocalStorage, type WatchedItem } from '@/hooks/use-local-storage'
import { useMounted } from '@/hooks/use-mounted'
import { useScrollToTop } from '@/hooks/use-scroll-to-top'
import { useSearchQueryParams } from '@/hooks/use-search-params'
import { type ResumePoint } from '@/hooks/use-series-progress'
import { Button } from '@/components/ui/button'
import { BlurredImage } from '@/components/blurred-image'
import { NewBadgeWhenRecent } from '@/components/new-badge-when-recent'
import { useSeriesPlayback } from '@/components/series/playback-context'
import { seasonTabId } from '@/components/series/selector'

// Weekly release cadence + a week's grace, mirroring the "New Episode" window
// streaming apps use. Keeps the badge cross-season: whichever season holds a
// recently-aired episode lights up automatically.
const NEW_EPISODE_DAYS = 14

// What each still paints at: a 9rem thumb beside the text on a phone, then a
// 2/3/4-column grid inside the container (1536px cap, 2rem gutters).
const STILL_SIZES =
  '(min-width: 1280px) 360px, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 9rem'

// Shared by the card and its placeholder, so the list lands exactly where the
// placeholder stood. On a phone the still sits beside the text, 16:9 however
// long the title is. It moves above the text from `sm` up, and on a phone whose
// font is so large that the list is under 12rem wide.
const EPISODE_GRID =
  '@container grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2 sm:gap-y-8 lg:grid-cols-3 xl:grid-cols-4'
const EPISODE_CARD = 'flex gap-3 sm:flex-col @max-[12rem]:flex-col'
const STILL_BOX =
  'aspect-video w-36 max-w-[45%] shrink-0 self-start rounded-lg sm:w-full sm:max-w-none @max-[12rem]:w-full @max-[12rem]:max-w-none'
const TEXT_COLUMN = 'flex min-w-0 flex-1 flex-col gap-1 py-0.5 sm:py-0'
const TITLE_TEXT = 'text-sm leading-snug sm:text-base'
const OVERVIEW_TEXT = 'text-xs leading-relaxed sm:text-sm'

interface EpisodesProps {
  episodes: EpisodeDetails[] | undefined
  /** How many TMDB says the season has, known before the list arrives. */
  episodeCount?: number
  selectedSeason: string
  isEpisodesLoading: boolean
  /** The visible list is the PREVIOUS season's — see use-season-episodes. */
  isSeasonStale?: boolean
  /** The request gave up. Not the same as a season with no episodes. */
  isEpisodesError?: boolean
  onRetry?: () => void
  backdrop_path: string
  poster_path: string
  series_name: string
  resume?: ResumePoint | null
}

const inThisSeason = (
  selectedSeason: string,
  season?: number,
  episode?: number
) => (Number(selectedSeason) === season && episode ? episode : null)

const initialCount = (
  episodes: EpisodeDetails[],
  focusEpisode: number | null
) =>
  episodesShownAtFirst(
    episodes.length,
    focusEpisode
      ? episodes.findIndex((episode) => episode.episode_number === focusEpisode)
      : -1
  )

// Animated three-bar equalizer marking the episode that's currently playing.
function NowPlayingBars() {
  return (
    <span className="flex h-3 items-end gap-[3px]" aria-hidden>
      {[0, 160, 320].map((delay) => (
        <span
          key={delay}
          className="w-[3px] origin-bottom animate-equalize rounded-full bg-primary-foreground motion-reduce:animate-none"
          style={{ height: '100%', animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  )
}

/**
 * An episode title is a spoiler.
 *
 * "Ozymandias", "The Rains of Castamere", "Who Shot Mr. Burns?" — a season
 * list is a list of things that are going to happen, sitting directly under
 * the player, and there is no way to use the episode picker without reading
 * it. With the setting on, an unwatched episode shows as its number, its still
 * is blurred past recognition and its synopsis is withheld — a still gives the
 * plot away as fast as a title does, now that the cards carry one.
 *
 * Anything already watched shows in full, because it cannot spoil what you
 * have seen — and the episode currently playing too, since you just chose it.
 */
const maskedName = (episodeNumber: number): string => `Episode ${episodeNumber}`

const stateChipClass = 'bg-primary-fill text-primary-foreground'

export const Episodes = ({
  episodes,
  episodeCount,
  selectedSeason,
  isEpisodesLoading,
  isSeasonStale,
  isEpisodesError,
  onRetry,
  backdrop_path,
  poster_path,
  series_name,
  resume,
}: EpisodesProps) => {
  const router = useRouter()
  const [watchedItems, setWatchedItems] = useLocalStorage('watchedItems', [])
  const { episodeQueryINT, seasonQueryINT } = useSearchQueryParams()
  const { playing, requestPlay } = useSeriesPlayback()
  const { scrollToTop } = useScrollToTop()
  const {
    isEpisodeCompleted,
    toggleEpisodeCompleted,
    markEpisodesCompleted,
    unmarkEpisodes,
  } = useCompletedMedia()
  const { prefs } = useAccount()
  const spoilerFree = prefs.spoilerFree === true
  // Per-episode, and deliberately not persisted: revealing one title is a
  // decision about one episode in one sitting, not a setting. It resets on
  // navigation, which is the behaviour somebody who turned this on wants.
  const [revealed, setRevealed] = React.useState<Set<number>>(new Set())
  const reveal = React.useCallback((episodeNumber: number) => {
    setRevealed((current) => new Set(current).add(episodeNumber))
  }, [])
  // Which season's "Show all" was pressed. Keyed by season so switching
  // seasons folds the next one back to its opening count.
  const [expandedSeason, setExpandedSeason] = React.useState<string | null>(
    null
  )
  // localStorage is client-only — gate the completed ticks and the progress
  // bars on mount to stay hydration-safe (same rule as NewBadgeWhenRecent).
  const isMounted = useMounted()

  const upNextEpisode = inThisSeason(
    selectedSeason,
    resume?.season,
    resume?.episode
  )
  // "Playing" is what the embed is actually loaded with, NOT what ?season/
  // ?episode says: opening a continue-watching link points the page at an
  // episode without starting it, and a card that isn't playing must not claim to.
  const playingEpisode = inThisSeason(
    selectedSeason,
    playing?.season,
    playing?.episode
  )
  const selectedEpisode = inThisSeason(
    selectedSeason,
    seasonQueryINT,
    episodeQueryINT
  )
  const focusEpisode = playingEpisode ?? selectedEpisode ?? upNextEpisode

  // Where each episode was left, read once per season and again whenever
  // playback moves on (the player has just written the last one's position).
  const positions = React.useMemo<Record<string, PlaybackPosition>>(
    () => (isMounted ? readPositionMap() : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isMounted, episodes, playing?.season, playing?.episode]
  )

  const buildCompletionMeta = (episode: EpisodeDetails) => ({
    showId: episode.show_id,
    season: Number(selectedSeason),
    episode: episode.episode_number,
    seriesName: series_name,
    overview: episode.overview ?? '',
    backdrop_path: backdrop_path,
    poster_path: poster_path,
  })

  const handleWatchEpisode = (episode: EpisodeDetails) => {
    const existingItemIndex = watchedItems.findIndex(
      (item) => item.type === 'series' && item.id === episode?.show_id
    )
    let nextItems: WatchedItem[]
    if (existingItemIndex === -1) {
      nextItems = [
        ...watchedItems,
        {
          id: episode?.show_id,
          title: series_name,
          poster_path: poster_path,
          type: 'series',
          season: Number(selectedSeason),
          episode: episode?.episode_number,
          overview: episode?.overview,
          backdrop_path: backdrop_path,
          added_at: new Date().toISOString(),
          modified_at: new Date().toISOString(),
        },
      ]
      trackWatchHistoryAdded({
        media_id: episode?.show_id,
        media_type: 'tv',
        title: series_name,
      })
    } else {
      const existingItem = watchedItems[existingItemIndex]

      nextItems = [...watchedItems]
      nextItems[existingItemIndex] = {
        ...existingItem,
        season: Number(selectedSeason),
        episode: episode?.episode_number,
        modified_at: new Date().toISOString(),
      }
      trackWatchHistoryUpdated({
        media_id: episode?.show_id,
        media_type: 'tv',
        season: Number(selectedSeason),
        episode: episode?.episode_number,
      })
    }
    // What the tap ASKED for, first, right after the tap paints (the player
    // swap inside the click was the card's INP). Clicking a card IS the play
    // intent, so start the embed directly instead of letting the URL trigger
    // it — the params can already point at this episode (arriving from
    // continue-watching), and then nothing would change.
    startEpisode(
      { season: Number(selectedSeason), episode: episode?.episode_number },
      {
        play: requestPlay,
        navigate: (target) =>
          router.push(`?season=${target.season}&episode=${target.episode}`, {
            scroll: false,
          }),
        scroll: scrollToTop,
      }
    )

    /*
     * Everything below is bookkeeping, and it used to run BEFORE the play —
     * two localStorage round trips over the whole watch history, a PostHog
     * person-property write, and a completion pass over every earlier episode
     * in the season, all inside the click. TV detail pages are where this
     * site's interaction latency lives: p75 INP is 384ms on the busiest one
     * and over a second on three others, against a 200ms "good" threshold, and
     * these cards are the only thing on the page doing work like this on a tap.
     *
     * None of it is visible, so none of it needs to be in the way of the
     * frame that shows playback starting. Deferring past the next paint hands
     * the browser the interaction back immediately; the work still happens,
     * a tick later, in the same order.
     */
    const commitProgress = () => {
      noteReferralActivity()
      setWatchedItems(nextItems)
      // episodes.tsx writes localStorage directly (not via useWatchedMedia), so
      // sync the PostHog person profile's watch stats here too.
      syncWatchStats(nextItems)

      // Completion is unobservable on most servers (a cross-origin embed), so
      // infer it linearly: starting an episode means the earlier ones in this
      // season are done. The episode being started is NOT marked — only what
      // came before it.
      const earlier = (episodes ?? []).filter(
        (candidate) => candidate.episode_number < episode.episode_number
      )
      const ticked = markEpisodesCompleted(earlier.map(buildCompletionMeta))
      // One is somebody watching in order. More is a jump, or a stray tap on
      // episode 10, and nine ticks nobody asked for need a way back.
      if (ticked.length > 1) {
        toast(`Marked ${ticked.length} earlier episodes as watched`, {
          duration: 8000,
          action: { label: 'Undo', onClick: () => unmarkEpisodes(ticked) },
        })
      }
    }

    // requestIdleCallback where it exists, a macrotask where it does not
    // (Safari). Either way it lands after the browser has painted the tap.
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(commitProgress, { timeout: 1000 })
    } else {
      setTimeout(commitProgress, 0)
    }
  }

  const listRef = React.useRef<HTMLOListElement>(null)
  const expanded = expandedSeason === selectedSeason
  const total = episodes?.length ?? 0
  const openingCount = episodes ? initialCount(episodes, focusEpisode) : 0
  const shown = episodes?.slice(0, expanded ? total : openingCount) ?? []
  // On mount, because "tomorrow" depends on the visitor's calendar.
  const notOut = React.useMemo(
    () => unairedEpisodes(isMounted ? (episodes ?? []) : []),
    [isMounted, episodes]
  )
  const foldable = total > openingCount

  // The button sits under the list, so growing or folding it moves the button by
  // thousands of pixels. A keyboard or a remote goes to where reading goes on.
  const showAll = (event: React.MouseEvent) => {
    flushSync(() => setExpandedSeason(selectedSeason))
    // A click made with a pointer has a click count; Enter and OK have none.
    if (event.detail) return
    const added = [...(listRef.current?.children ?? [])].slice(openingCount)
    added
      .map((item) => item.querySelector('button'))
      .find(Boolean)
      ?.focus()
  }
  const showFewer = () => {
    flushSync(() => setExpandedSeason(null))
    const tab = document.getElementById(seasonTabId(selectedSeason))
    tab?.focus({ preventScroll: true })
    tab?.scrollIntoView({ block: 'center' })
  }

  return (
    <div
      className={cn(
        'relative transition-opacity duration-200 motion-reduce:transition-none',
        // These cards belong to the season the visitor just left. Keeping them
        // on screen avoids an empty flash; dimming them and making them inert
        // is what stops them reading as the season now named above. Inert and
        // not only click-proof: Enter on one played it under the new season.
        isSeasonStale && 'opacity-40'
      )}
      inert={isSeasonStale}
      aria-busy={isSeasonStale || undefined}
    >
      {!episodes?.length && isEpisodesLoading && (
        <EpisodeSkeletons {...seasonPlaceholder(episodeCount, focusEpisode)} />
      )}
      {/* A failed request is not an empty season. Saying "no episodes found"
          when the call never answered blames the show for our outage, and
          leaves the one useful action — try again — off the screen. */}
      {isEpisodesError && !episodes?.length && (
        <div
          role="status"
          className="flex flex-col items-center gap-2 rounded-xl bg-card/40 py-12 text-center text-sm text-muted-foreground ring-1 ring-white/5"
        >
          <Tv className="size-6 opacity-60" aria-hidden />
          <span>Couldn’t load this season.</span>
          {onRetry ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                // The skeleton replaces this button, and a keyboard or a remote
                // would be dropped at the top of the page.
                document.getElementById(seasonTabId(selectedSeason))?.focus()
                retryWithCheck()
                onRetry()
              }}
            >
              Try again
            </Button>
          ) : null}
        </div>
      )}
      {!episodes?.length && !isEpisodesLoading && !isEpisodesError && (
        <div
          role="status"
          className="flex flex-col items-center gap-2 rounded-xl bg-card/40 py-12 text-center text-sm text-muted-foreground ring-1 ring-white/5"
        >
          <Tv className="size-6 opacity-60" aria-hidden />
          No episodes for this season yet.
        </div>
      )}
      {shown.length ? (
        <ol ref={listRef} className={EPISODE_GRID}>
          {shown.map((episode) => {
            const number = episode.episode_number
            const isActive = playingEpisode === number
            // The one playing stays a normal card, however TMDB dates it.
            const unaired = isActive ? null : (notOut.get(number) ?? null)
            const isUpNext = isMounted && !isActive && upNextEpisode === number
            const completed =
              isMounted &&
              isEpisodeCompleted(
                episode.show_id,
                Number(selectedSeason),
                number
              )
            const share = completed
              ? null
              : resumeShare(
                  positions[
                    playbackKey(
                      'tv',
                      episode.show_id,
                      Number(selectedSeason),
                      number
                    )
                  ],
                  episode.runtime
                )
            // isMounted, so the server and the first client pass render the
            // real name and the markup matches. Part-way through counts as
            // chosen, like the one playing: it is not ahead of anybody.
            const masked =
              isMounted &&
              spoilerFree &&
              !completed &&
              !isActive &&
              share === null &&
              !revealed.has(number)

            return (
              <li key={episode.id}>
                <EpisodeCard
                  episode={episode}
                  fallbackArt={backdrop_path}
                  isActive={isActive}
                  unaired={unaired}
                  upNextLabel={
                    isUpNext ? upNextText(resume?.isNext) : undefined
                  }
                  completed={completed}
                  masked={masked}
                  share={share}
                  onPlay={() => handleWatchEpisode(episode)}
                  onToggleWatched={() => {
                    trackEpisodeToggled({
                      media_id: episode.show_id,
                      season: Number(selectedSeason),
                      episode: episode.episode_number,
                      completed: !completed,
                    })
                    toggleEpisodeCompleted(buildCompletionMeta(episode))
                  }}
                  onReveal={() => reveal(number)}
                />
              </li>
            )
          })}
        </ol>
      ) : null}
      {foldable ? (
        <div className="mt-6 flex justify-center">
          <Button
            variant="secondary"
            className="rounded-full px-6"
            onClick={expanded ? showFewer : showAll}
          >
            {expanded ? 'Show fewer' : `Show all ${total} episodes`}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

// "Up next" when the stored episode is finished and we moved past it;
// otherwise the visitor is part-way through and "Continue" is the honest word.
const upNextText = (isNext?: boolean) => (isNext ? 'Up next' : 'Continue')

const playLabel = (
  episode: EpisodeDetails,
  isActive: boolean,
  masked: boolean
) => {
  const name = masked ? '' : `: ${episode.name}`
  const verb = isActive ? 'Playing' : 'Play'
  return `${verb} episode ${episode.episode_number}${name}`
}

interface EpisodeCardProps {
  episode: EpisodeDetails
  /** The series backdrop, for an episode TMDB has no still for yet. */
  fallbackArt: string
  isActive: boolean
  /** Set while the episode cannot be played yet. */
  unaired: AiringLabel | null
  /** Set on the episode continue-watching points at. */
  upNextLabel?: string
  completed: boolean
  masked: boolean
  /** 0-1 into the episode, or null when there is nothing to resume. */
  share: number | null
  onPlay: () => void
  onToggleWatched: () => void
  onReveal: () => void
}

/**
 * One episode: its still, its number and name, when it aired, how long it
 * runs, and the first lines of its synopsis.
 *
 * A row of text in a 288px scroll box used to be the whole picker. TMDB sends
 * a still, a synopsis and a runtime with every episode, and services/season-
 * details.ts already keeps them — so the cards cost no request that was not
 * already being made.
 *
 * The card is a stretched button: one <button> covers it and starts the
 * episode, and the two smaller controls (watched, reveal) are SIBLING buttons
 * stacked above it. Nesting them inside the play button, as the rows did, is
 * invalid HTML that left the watched tick as a span pretending to be a button.
 *
 * An unaired episode starts nothing, because starting it would tick every
 * earlier episode as watched: its button says when it airs. It keeps its tick
 * only if it was ticked, so that can be undone.
 */
const EpisodeCard = React.memo(function EpisodeCard({
  episode,
  fallbackArt,
  isActive,
  unaired,
  upNextLabel,
  completed,
  masked,
  share,
  onPlay,
  onToggleWatched,
  onReveal,
}: EpisodeCardProps) {
  const number = episode.episode_number
  const art = episode.still_path ?? fallbackArt
  const meta = [
    `E${number}`,
    episode.air_date && !unaired ? dateFormatter(episode.air_date, true) : null,
    episode.runtime ? `${episode.runtime} min` : null,
  ].filter(Boolean)

  return (
    <div className={cn(EPISODE_CARD, 'group/ep relative')}>
      {/* The whole card, as one target, and first in the tab order. The
          artwork and text paint over it but take no pointer events, so a
          click anywhere lands here; only the two controls on the still
          (watched, reveal) take their own. */}
      <button
        type="button"
        // Nothing to start before it airs, but a card that ignores the tap
        // reads as broken, so it says when (17 dead taps, December 2026).
        onClick={unaired ? () => sayWhenItAirs(number, unaired) : onPlay}
        aria-current={isActive ? 'true' : undefined}
        aria-label={
          unaired
            ? `Episode ${number}, not out yet. ${unaired.label}`
            : playLabel(episode, isActive, masked)
        }
        className={cn(
          'absolute -inset-1.5 rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
          !unaired && 'cursor-pointer'
        )}
      />
      <div
        className={cn(
          STILL_BOX,
          'pointer-events-none relative overflow-hidden bg-muted shadow-[0_6px_20px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/10 transition-shadow duration-200',
          isActive && 'ring-2 ring-primary',
          upNextLabel && 'ring-primary/50'
        )}
      >
        {art ? (
          <BlurredImage
            src={getImageURL(art)}
            alt=""
            fill
            sizes={STILL_SIZES}
            className={cn(
              'size-full object-cover transition-[transform,filter] duration-300 ease-out motion-reduce:transition-none',
              !unaired &&
                'group-hover/ep:scale-[1.04] motion-reduce:group-hover/ep:scale-100',
              masked &&
                episode.still_path &&
                'scale-110 blur-xl group-hover/ep:scale-110',
              completed && 'opacity-80',
              // The show's picture, not this episode's, so it stays in the back.
              !episode.still_path && 'opacity-45 saturate-50'
            )}
          />
        ) : null}
        {/* Without a still of its own a card has the show's picture, the same
            one on every card, so the number is what tells them apart. It makes
            room for the play button. */}
        {episode.still_path || isActive ? null : (
          <span
            aria-hidden
            className={cn(
              'absolute inset-0 grid place-items-center text-3xl font-bold text-foreground/60 tabular-nums transition-opacity duration-200 motion-reduce:transition-none',
              !unaired &&
                'group-focus-within/ep:opacity-0 group-hover/ep:opacity-0'
            )}
          >
            {number}
          </span>
        )}
        <span
          aria-hidden
          className="absolute inset-0 bg-linear-to-t from-black/55 via-transparent to-transparent"
        />
        {/* The play affordance, centred, on hover or keyboard focus — and
            always on the episode that is playing, as the equaliser. */}
        <span
          aria-hidden
          className={cn(
            'absolute top-1/2 left-1/2 grid size-10 -translate-1/2 place-items-center rounded-full bg-black/55 text-white ring-1 ring-white/25 transition-opacity duration-200 motion-reduce:transition-none sm:size-12',
            'opacity-0 group-focus-within/ep:opacity-100 group-hover/ep:opacity-100',
            unaired && 'hidden',
            isActive && 'bg-primary-fill opacity-100 ring-0'
          )}
        >
          {isActive ? (
            <NowPlayingBars />
          ) : (
            <Play className="size-4 translate-x-px fill-current sm:size-5" />
          )}
        </span>
        <span className="absolute top-1.5 left-1.5 flex flex-wrap items-center gap-1">
          {isActive ? (
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-semibold sm:text-xs',
                stateChipClass
              )}
            >
              Now playing
            </span>
          ) : null}
          {upNextLabel ? (
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-semibold sm:text-xs',
                stateChipClass
              )}
            >
              {upNextLabel}
            </span>
          ) : null}
          {unaired ? (
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10px] font-semibold sm:text-xs',
                unaired.urgent
                  ? stateChipClass
                  : 'bg-black/65 text-white ring-1 ring-white/20'
              )}
            >
              {unaired.label}
            </span>
          ) : null}
          <NewBadgeWhenRecent
            date={episode.air_date}
            withinDays={NEW_EPISODE_DAYS}
            className="static"
          />
        </span>
        {/* Tick off / un-tick. Always shown once ticked, on hover or focus
            otherwise — and always on a touch screen, which has no hover. A
            sibling of the card's play button, not nested in it. */}
        {unaired && !completed ? null : (
          <button
            type="button"
            onClick={onToggleWatched}
            aria-pressed={completed}
            aria-label={
              completed
                ? `Mark episode ${number} as not watched`
                : `Mark episode ${number} as watched`
            }
            className={cn(
              // The circle is 28px on a phone and 32px above; the hit area is
              // 44px on both. A miss lands on the card and starts the episode.
              'after:absolute after:-top-1 after:-right-1 after:-bottom-3 after:-left-3 sm:after:-inset-1.5',
              'pointer-events-auto absolute top-1 right-1 grid size-7 cursor-pointer place-items-center rounded-full transition-opacity duration-150 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:top-1.5 sm:right-1.5 sm:size-8',
              completed
                ? 'bg-emerald-500 text-white'
                : 'bg-black/30 text-white/75 opacity-0 ring-1 ring-white/30 group-hover/ep:opacity-100 hover:bg-black/70 hover:text-white [@media(hover:none)]:opacity-100'
            )}
          >
            <Check
              className="size-4"
              strokeWidth={completed ? 3 : 2.25}
              aria-hidden
            />
          </button>
        )}
        {masked ? (
          <button
            type="button"
            onClick={(event) => {
              // This button goes with the mask, so the focus moves to the card.
              if (!event.detail) {
                const card = event.currentTarget.closest('li')
                const other = [
                  ...(card?.querySelectorAll('button') ?? []),
                ].find((button) => button !== event.currentTarget)
                other?.focus()
              }
              onReveal()
            }}
            aria-label={`Show episode ${number}`}
            className="pointer-events-auto absolute bottom-1 left-1 inline-flex cursor-pointer items-center gap-1 rounded-full bg-black/65 px-2 py-1 text-[11px] font-medium text-white ring-1 ring-white/20 hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden sm:bottom-1.5 sm:left-1.5"
          >
            <Eye className="size-3.5" aria-hidden />
            Show
          </button>
        ) : null}
        {share !== null ? (
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-1 bg-white/25"
          >
            <span
              className="block h-full bg-primary"
              style={{ width: `${Math.round(share * 100)}%` }}
            />
          </span>
        ) : null}
      </div>

      <div className={cn(TEXT_COLUMN, 'pointer-events-none')}>
        {/* Each part hangs its dot in its own left gutter and the row is pulled
            left by one gutter, so a dot that would start or end a line is cut. */}
        <p className="overflow-hidden text-xs text-muted-foreground tabular-nums">
          <span className="-ml-4 flex flex-wrap">
            {meta.map((part) => (
              <span
                key={part}
                className="relative pl-4 first:font-semibold first:text-foreground/70"
              >
                <span aria-hidden className="absolute left-0 w-4 text-center">
                  ·
                </span>
                {part}
              </span>
            ))}
          </span>
        </p>
        <h3
          className={cn(
            TITLE_TEXT,
            'line-clamp-2 font-semibold wrap-anywhere',
            isActive && 'text-primary',
            unaired && 'font-medium text-muted-foreground',
            masked && 'font-medium text-muted-foreground italic'
          )}
        >
          {masked ? maskedName(number) : episode.name}
        </h3>
        {!masked && episode.overview ? (
          <p
            className={cn(OVERVIEW_TEXT, 'line-clamp-2 text-muted-foreground')}
          >
            {episode.overview}
          </p>
        ) : null}
      </div>
    </div>
  )
})

// The loading state, in the shape of what it stands in for: the same boxes, and
// text lines measured in the real text's own line height. The list pulses as
// ONE element: a pulse per bar was 32 animations restyled every frame.
export const EpisodeSkeletons = ({
  cards,
  showAll,
}: ReturnType<typeof seasonPlaceholder>) => (
  <div aria-hidden className="animate-pulse">
    <ol className={EPISODE_GRID}>
      {Array.from({ length: cards }, (_, index) => (
        <li key={index} className={EPISODE_CARD}>
          <span className={cn(STILL_BOX, 'block bg-muted/60')} />
          <span className={TEXT_COLUMN}>
            <span className="flex h-lh items-center text-xs">
              <span className="h-3 w-24 rounded bg-muted/50" />
            </span>
            <span className={cn(TITLE_TEXT, 'flex h-lh items-center')}>
              <span className="h-4 w-3/4 rounded bg-muted/60" />
            </span>
            <span
              className={cn(
                OVERVIEW_TEXT,
                'flex h-[2lh] flex-col justify-around'
              )}
            >
              <span className="h-3 w-full rounded bg-muted/40" />
              <span className="h-3 w-2/3 rounded bg-muted/40" />
            </span>
          </span>
        </li>
      ))}
    </ol>
    {showAll ? (
      <span className="mx-auto mt-6 block h-10 w-44 rounded-full bg-muted/50" />
    ) : null}
  </div>
)
