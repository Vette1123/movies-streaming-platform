'use client'

import * as React from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import {
  Clock,
  Film,
  Heart,
  Home,
  Link2,
  Search,
  Tv,
  WifiOff,
  X,
} from 'lucide-react'
import { useDebouncedCallback } from 'use-debounce'

import { MediaType } from '@/types/media'
import { siteConfig } from '@/config/site'
import { SUPPORT_PRICES } from '@/config/support'
import {
  trackCommandShortcutUsed,
  trackFeatureUsed,
  trackSearchNoResults,
  trackSearchOpened,
  trackSearchPerformed,
  trackSearchResultClicked,
  trackSupportCtaClicked,
} from '@/lib/analytics'
import { searchMediaApi } from '@/lib/api-client'
import { COMPANION_APPS, openStoreListing, storesLabel } from '@/lib/apps'
import { allowCheckAgain } from '@/lib/challenge-hop'
import { SEARCH_DEBOUNCE } from '@/lib/constants'
import { mediaDetailHref, resolveMediaType } from '@/lib/media'
import { tintBackground } from '@/lib/monogram'
import { returnFocusTo } from '@/lib/overlay-focus'
import { chipRowState } from '@/lib/search-chip-row'
import { shortcutsVisible } from '@/lib/search-shortcuts'
import { handleImageFallbackError } from '@/lib/tmdbConfig'
import {
  cn,
  getThumbBackdropURL,
  getThumbPosterURL,
  pluralize,
} from '@/lib/utils'
import { useAccountIdentity } from '@/hooks/use-account'
import { useCMDKListener } from '@/hooks/use-cmdk-listener'
import { usePaintedOpen } from '@/hooks/use-painted-open'
import { useRecentSearches } from '@/hooks/use-recent-searches'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Chip, chipVariants } from '@/components/ui/chip'
import {
  CommandDialog,
  CommandDialogProps,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Skeleton } from '@/components/ui/skeleton'
import { APP_ICONS } from '@/components/companion-app-icon'
import { Icons } from '@/components/icons'

type SearchStatus = 'idle' | 'loading' | 'empty' | 'link' | 'failed' | 'results'
type MediaFilter = 'all' | 'movie' | 'tv'

/**
 * How the last request ENDED, as distinct from what it found.
 *
 * 'failed' is a request that never answered — measured at roughly a third of
 * /api/search calls over 24h, and every one of them drew the same "No results
 * found" panel as a genuine miss. Telling somebody the catalogue is empty when
 * the request timed out is how they stop looking for a film the site has.
 * 'link' is a pasted URL, which was 29% of all zero-result searches; TMDB can
 * never match one, so the picker says so rather than pretending to have looked.
 */
type SearchOutcome = 'ok' | 'failed' | 'link'

const compactNumber = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Derive the search panel's status from its inputs. Kept as a flat guard chain
// (no nested ternaries) so the precedence idle→loading→empty→results is obvious.
function computeSearchStatus(
  trimmedQuery: string,
  isLoading: boolean,
  hasSearched: boolean,
  visibleCount: number,
  outcome: SearchOutcome
): SearchStatus {
  if (!trimmedQuery) return 'idle'
  if (isLoading) return 'loading'
  if (outcome === 'failed') return 'failed'
  if (outcome === 'link') return 'link'
  if (hasSearched && visibleCount === 0) return 'empty'
  return 'results'
}

// Heading shown above the command-menu list, per status.
function buildResultsHeading(
  status: SearchStatus,
  recentCount: number,
  resultCount: number
) {
  if (status === 'idle' && recentCount > 0) return 'Recent searches'
  if (status === 'results' && resultCount > 0) {
    return `Search Movies & Series · ${resultCount} ${pluralize(resultCount, 'result')}`
  }
  return 'Search Movies & Series...'
}

/**
 * The panel shown when there is nothing to list.
 *
 * One shell for all three reasons — nothing matched, the request failed, a link
 * was pasted — because they are the same object with different words, and three
 * hand-built copies is how one of them ends up a different size from the others.
 */
function SearchNotice({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  title: string
  children: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-1 px-4 py-6 text-center"
    >
      <Icon className="size-5 text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      <p className="w-full text-xs wrap-break-word text-muted-foreground">
        {children}
      </p>
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  )
}

const HighlightedText = React.memo(function HighlightedText({
  text,
  query,
}: {
  text: string
  query: string
}) {
  if (!text) return null
  if (!query) return <>{text}</>

  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, 'i'))
  const lowered = query.toLowerCase()

  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === lowered ? (
          <mark
            key={i}
            className="rounded-sm bg-primary/25 px-0.5 text-foreground"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  )
})

const mediaHref = (movie: MediaType) =>
  mediaDetailHref(resolveMediaType(movie), movie.id)

// The cmdk value of a result row — one place, because the row and the
// "select the first result" step must agree on it exactly.
const resultValue = (movie: MediaType) => `${movie.id}-${movie.title}`

const THUMB_FRAME =
  'relative aspect-video h-[54px] shrink-0 overflow-hidden rounded-md bg-muted shadow-sm ring-1 ring-border/60'

/** The still for a result: backdrop, else poster, else null (monogram tile). */
const resultThumbSource = (movie: MediaType) => {
  if (movie?.backdrop_path)
    return {
      src: getThumbBackdropURL(movie.backdrop_path),
      fit: 'object-cover',
    }
  if (movie?.poster_path)
    return {
      src: getThumbPosterURL(movie.poster_path),
      fit: 'object-cover object-top',
    }
  return null
}

// alt="": the title is printed right beside it in the same option, so a
// screen reader would otherwise read it twice.
function ResultThumb({ movie }: { movie: MediaType }) {
  const source = resultThumbSource(movie)
  if (!source)
    return (
      <div
        style={tintBackground(movie?.title ?? '')}
        className="flex aspect-video h-[54px] shrink-0 items-center justify-center rounded-md text-white/80 shadow-sm ring-1 ring-white/10 ring-inset"
      >
        {movie?.media_type === 'tv' ? (
          <Tv className="size-4" aria-hidden />
        ) : (
          <Film className="size-4" aria-hidden />
        )}
      </div>
    )
  return (
    <div className={THUMB_FRAME}>
      <Image
        src={source.src}
        alt=""
        fill
        sizes="96px"
        className={source.fit}
        draggable={false}
        unoptimized
        onError={(e) => handleImageFallbackError(e.currentTarget)}
      />
    </div>
  )
}

export function CommandMenu({ ...props }: CommandDialogProps) {
  const { open, setOpen, runCommand, isLoading, setIsLoading } =
    useCMDKListener()
  // The list (recent searches, shortcuts, companion apps) mounts one frame
  // after the dialog; the input stays in the tap for the iOS keyboard.
  const bodyReady = usePaintedOpen(open)
  const [data, setData] = React.useState<MediaType[]>([])
  const [query, setQuery] = React.useState('')
  const [hasSearched, setHasSearched] = React.useState(false)
  const [outcome, setOutcome] = React.useState<SearchOutcome>('ok')
  // What actually produced these results, when it was not what they typed.
  const [matchedQuery, setMatchedQuery] = React.useState<string | null>(null)
  const [mediaFilter, setMediaFilter] = React.useState<MediaFilter>('all')
  // The highlighted row, held here instead of inside cmdk — see the comment
  // above `resultsShown` for why cmdk cannot be left to pick it.
  const [selected, setSelected] = React.useState('')
  const listRef = React.useRef<HTMLDivElement>(null)
  const openerRef = React.useRef<HTMLButtonElement>(null)
  const leavingRef = React.useRef(false)
  const {
    recent,
    add: addRecent,
    remove: removeRecent,
    clear: clearRecent,
  } = useRecentSearches()
  const router = useRouter()
  const { ready, pro } = useAccountIdentity()
  const supporter = ready && pro

  // Sequence id to drop stale responses when the user types quickly.
  const requestSeqRef = React.useRef(0)
  // The in-flight request, so the next keystroke can cancel it.
  const abortRef = React.useRef<AbortController | null>(null)
  // Tracks last result count so skeletons match list height between queries.
  const [skeletonCount, setSkeletonCount] = React.useState(4)

  const trimmedQuery = query.trim()

  // Fire once each time the palette opens (button click or ⌘K).
  React.useEffect(() => {
    if (!open) return
    trackSearchOpened()
    allowCheckAgain()
  }, [open])

  const runSearch = React.useCallback(
    async (value: string) => {
      const trimmed = value.trim()
      if (!trimmed) return
      const seq = ++requestSeqRef.current
      // Cancel the request this one supersedes. The sequence number already
      // discards its ANSWER; aborting stops us PAYING for it — one Worker
      // invocation and one TMDB call per keystroke that nobody ever reads.
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      try {
        const res = await searchMediaApi(trimmed, controller.signal)
        if (seq !== requestSeqRef.current) return
        const results = res?.results ?? []
        setOutcome(res?.pastedUrl ? 'link' : 'ok')
        setMatchedQuery(res?.matchedQuery ?? null)
        setData(results)
        setHasSearched(true)
        const renderable = results.filter(
          (m) => m?.media_type !== ('person' as MediaType['media_type'])
        ).length
        trackSearchPerformed({ query: trimmed, results_count: renderable })
        if (renderable === 0) {
          trackSearchNoResults({ query: trimmed })
        }
        if (renderable > 0) {
          setSkeletonCount(Math.max(3, Math.min(6, renderable)))
          addRecent(trimmed)
        }
      } catch (error) {
        // An abort is this component's own doing, not a failure to report.
        if (error instanceof DOMException && error.name === 'AbortError') return
        if (seq !== requestSeqRef.current) return
        setOutcome('failed')
        setMatchedQuery(null)
        setData([])
        setHasSearched(true)
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false)
        }
      }
    },
    [setIsLoading, addRecent]
  )

  const debouncedRunSearch = useDebouncedCallback(runSearch, SEARCH_DEBOUNCE)

  // Run a term immediately (used by recent-search chips), bypassing the debounce.
  const submitSearch = React.useCallback(
    (term: string) => {
      setQuery(term)
      if (!term.trim()) return
      setIsLoading(true)
      void runSearch(term)
    },
    [runSearch, setIsLoading]
  )

  const handleValueChange = (value: string) => {
    setQuery(value)
    setSelected('')
    const trimmed = value.trim()
    if (!trimmed) {
      debouncedRunSearch.cancel()
      requestSeqRef.current++
      abortRef.current?.abort()
      setData([])
      setHasSearched(false)
      setOutcome('ok')
      setMatchedQuery(null)
      setIsLoading(false)
      return
    }
    setIsLoading(true)
    void debouncedRunSearch(trimmed)
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      debouncedRunSearch.cancel()
      requestSeqRef.current++
      abortRef.current?.abort()
      setQuery('')
      setData([])
      setHasSearched(false)
      setOutcome('ok')
      setMatchedQuery(null)
      setIsLoading(false)
      setMediaFilter('all')
      setSelected('')
    }
  }

  const goTo = (href: string) => {
    leavingRef.current = true
    runCommand(() => router.push(href))
  }

  // Dismissed, focus goes back to the button. After picking a page it must not:
  // the next Space there would open search again instead of scrolling.
  const handleCloseFocus = (event: Event) => {
    if (leavingRef.current) event.preventDefault()
    else returnFocusTo(openerRef.current, event)
    leavingRef.current = false
  }

  const visibleResults = React.useMemo(
    () =>
      (data ?? [])
        .filter(
          (movie) => movie?.media_type !== ('person' as MediaType['media_type'])
        )
        .sort((a, b) => (b?.vote_average ?? 0) - (a?.vote_average ?? 0)),
    [data]
  )

  // Counts per media type drive the filter chips; results respect the active
  // filter. `search/multi` already returns both movies and TV, so this is a
  // pure client-side narrowing with no extra request.
  const counts = React.useMemo(
    () => ({
      all: visibleResults.length,
      movie: visibleResults.filter((m) => m.media_type === 'movie').length,
      tv: visibleResults.filter((m) => m.media_type === 'tv').length,
    }),
    [visibleResults]
  )

  // If the chosen type has nothing in the current results, transparently show
  // All (derived, so no state churn when a new query changes the mix).
  const effectiveFilter: MediaFilter =
    mediaFilter !== 'all' && counts[mediaFilter] === 0 ? 'all' : mediaFilter

  const filteredResults = React.useMemo(
    () =>
      effectiveFilter === 'all'
        ? visibleResults
        : visibleResults.filter((m) => m.media_type === effectiveFilter),
    [visibleResults, effectiveFilter]
  )

  // Why the selection is ours, and the fix for a results list you could not
  // scroll on a phone. cmdk re-selects "the first item" on every keystroke and
  // scrolls the row that WAS highlighted into view — but search is async, so at
  // that moment the only rows are the shortcuts. A finger resting on the open
  // palette highlights one (touch-move selects), typing scrolled it into view,
  // the results landed above it, and scroll anchoring held the shortcut in
  // place: with the keyboard up the list sat at its end, a swipe for the
  // results moved nothing, and Enter opened the shortcut. So a keystroke clears
  // the highlight (nothing stale to scroll to), and each new result set — a new
  // query or a filter chip — selects its first row and starts at the top.
  // `pnpm search:probe` pins all three.
  const [resultsShown, setResultsShown] = React.useState(filteredResults)
  if (resultsShown !== filteredResults) {
    setResultsShown(filteredResults)
    // No results: keep the row cmdk picked, so something is always active.
    if (filteredResults[0]) setSelected(resultValue(filteredResults[0]))
  }
  React.useLayoutEffect(() => {
    listRef.current?.scrollTo({ top: 0 })
  }, [filteredResults])

  const status: SearchStatus = computeSearchStatus(
    trimmedQuery,
    isLoading,
    hasSearched,
    visibleResults.length,
    outcome
  )

  const chipRow = chipRowState(status, visibleResults.length)
  const showShortcuts = shortcutsVisible(status)

  const resultsHeading = buildResultsHeading(
    status,
    recent.length,
    filteredResults.length
  )

  return (
    <>
      <Button
        ref={openerRef}
        variant="outline"
        className={cn(
          // Widens only where there is room to spare. It used to jump to 16rem
          // at lg, which is exactly the band where the desktop nav is fighting
          // for the same pixels. Under 15rem it is a square with the icon.
          'relative w-full justify-start pl-9 text-sm text-muted-foreground transition-colors hover:border-primary/40 max-[15rem]:pr-0.5 sm:pr-14 md:w-44 min-[85rem]:w-52 2xl:w-64'
        )}
        onClick={() => setOpen(true)}
        {...props}
      >
        <Search
          className="absolute left-3 size-4 shrink-0 opacity-60"
          aria-hidden
        />
        <span className="truncate max-[15rem]:sr-only">Search...</span>
        <kbd className="pointer-events-none absolute top-1/2 right-2 hidden h-6 -translate-y-1/2 items-center gap-1 rounded-md border bg-background px-1.5 font-mono text-[11px] font-medium text-muted-foreground shadow-sm select-none sm:flex">
          <span className="text-sm leading-none">⌘</span>K
        </kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={handleOpenChange}
        onCloseAutoFocus={handleCloseFocus}
        shouldFilter={false}
        value={selected}
        onValueChange={setSelected}
      >
        <CommandInput
          placeholder="Type a command or search..."
          value={query}
          onValueChange={handleValueChange}
          isLoading={isLoading}
        />
        {chipRow !== 'none' && (
          <div
            aria-hidden={chipRow === 'reserved' || undefined}
            className={cn(
              'flex shrink-0 items-center gap-1.5 border-b px-3 py-2',
              chipRow === 'reserved' && 'invisible'
            )}
          >
            {(
              [
                ['all', 'All', counts.all],
                ['movie', 'Movies', counts.movie],
                ['tv', 'TV', counts.tv],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMediaFilter(key)}
                disabled={key !== 'all' && count === 0}
                aria-pressed={effectiveFilter === key}
                className={cn(
                  chipVariants({
                    variant: effectiveFilter === key ? 'primary' : 'neutral',
                    interactive: effectiveFilter === key ? 'current' : 'subtle',
                  }),
                  'cursor-pointer disabled:cursor-not-allowed disabled:opacity-40'
                )}
              >
                {label}
                <span
                  className={cn(
                    'rounded-full px-1.5 text-[10px] tabular-nums',
                    effectiveFilter === key
                      ? 'bg-primary-foreground/20'
                      : 'bg-muted-foreground/15'
                  )}
                >
                  {count}
                </span>
              </button>
            ))}
          </div>
        )}
        <CommandList
          ref={listRef}
          className="max-h-[75dvh] min-h-0 flex-1 sm:max-h-[74dvh] sm:basis-115"
        >
          {bodyReady && (
            <>
              <CommandGroup heading={resultsHeading}>
                {/* When the typed query found nothing and a looser one did, say
                which one. Quietly answering a different question is how a
                search that is trying to help ends up feeling broken. */}
                {status === 'results' && matchedQuery ? (
                  <p className="px-2 pb-1.5 text-xs text-muted-foreground">
                    No matches for “{trimmedQuery}”. Showing results for{' '}
                    <span className="font-medium text-foreground">
                      “{matchedQuery}”
                    </span>
                    .
                  </p>
                ) : null}

                {status === 'idle' &&
                  (recent.length > 0 ? (
                    <>
                      {recent.map((term) => (
                        <CommandItem
                          key={term}
                          value={`recent:${term}`}
                          onSelect={() => submitSearch(term)}
                          className="group/recent cursor-pointer hover:bg-accent"
                        >
                          <Clock
                            className="mr-2 size-4 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                          <span className="flex-1 truncate">{term}</span>
                          <button
                            type="button"
                            aria-label={`Remove “${term}” from recent searches`}
                            onClick={(e) => {
                              e.stopPropagation()
                              removeRecent(term)
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            className="tap-target ml-2 shrink-0 cursor-pointer rounded p-1.5 text-muted-foreground/60 opacity-0 transition group-hover/recent:opacity-100 group-data-[selected=true]/recent:opacity-100 hover:text-foreground focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                          >
                            <X className="size-3.5" />
                          </button>
                        </CommandItem>
                      ))}
                      {/* Removing several one X at a time shifts the list under the
                      pointer, which PostHog logged as rage clicks. One row
                      clears them all. */}
                      {recent.length > 1 && (
                        <CommandItem
                          key="clear-recent"
                          value="clear-recent"
                          onSelect={() => {
                            clearRecent()
                            trackFeatureUsed({
                              feature: 'recent_searches',
                              action: 'cleared',
                              count: recent.length,
                            })
                          }}
                          className="cursor-pointer text-xs text-muted-foreground"
                        >
                          <X className="mr-2 size-4 shrink-0" aria-hidden />
                          Clear recent searches
                        </CommandItem>
                      )}
                    </>
                  ) : (
                    <div
                      role="status"
                      className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"
                    >
                      <Search className="size-4" aria-hidden />
                      <p>Start typing to search movies & series…</p>
                    </div>
                  ))}

                {status === 'loading' && (
                  <div
                    role="status"
                    aria-live="polite"
                    aria-busy="true"
                    className="flex flex-col gap-1 py-1"
                  >
                    <span className="sr-only">Searching…</span>
                    {Array.from({ length: skeletonCount }).map((_, i) => (
                      <div key={i} className="flex items-center gap-3 p-2">
                        <Skeleton className="aspect-video h-[54px] shrink-0 rounded-md" />
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <Skeleton className="h-3.5 w-1/2" />
                          <Skeleton className="h-3 w-1/3" />
                          <Skeleton className="h-3 w-3/4" />
                        </div>
                        <Skeleton className="h-5 w-12 shrink-0 rounded-full" />
                      </div>
                    ))}
                  </div>
                )}

                {status === 'empty' && (
                  <SearchNotice icon={Icons.search} title="No results found">
                    Nothing matched “{trimmedQuery}”, and neither did the near
                    misses. Try a different title.
                  </SearchNotice>
                )}

                {/* A pasted link is a whole category of miss, not a spelling
                mistake — a quarter of the searches that found nothing were
                YouTube and Instagram addresses. Nothing here can match one, so
                say that plainly instead of blaming the catalogue. */}
                {status === 'link' && (
                  <SearchNotice icon={Link2} title="That’s a link, not a title">
                    Search looks for films and shows by name. Type what it is
                    called — “Fight Club” rather than the address of a clip.
                  </SearchNotice>
                )}

                {/* The one state this panel used to be unable to express. A request
                that never answered drew "No results found", which reads as "we
                do not have it" and stops the visitor looking. */}
                {status === 'failed' && (
                  <SearchNotice
                    icon={WifiOff}
                    title="Search didn’t answer"
                    action={
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          allowCheckAgain()
                          submitSearch(trimmedQuery)
                        }}
                      >
                        Try again
                      </Button>
                    }
                  >
                    That one is on us, not your spelling — the request did not
                    come back.
                  </SearchNotice>
                )}

                {status === 'results' &&
                  filteredResults.map((movie, index) => {
                    const href = mediaHref(movie)
                    const year = movie?.release_date
                      ? movie.release_date.split('-')[0]
                      : null
                    const rating = movie?.vote_average
                      ? movie.vote_average.toFixed(1)
                      : null
                    const imdbRating = movie?.imdbRating
                    const votes = movie?.vote_count
                      ? compactNumber.format(movie.vote_count)
                      : null
                    const showOriginal =
                      !!movie?.original_title &&
                      movie.original_title.toLowerCase() !==
                        (movie?.title ?? '').toLowerCase()

                    return (
                      <CommandItem
                        key={`${movie.media_type ?? 'movie'}-${movie.id}`}
                        value={resultValue(movie)}
                        className="group/command-item cursor-pointer transition-colors duration-200 hover:bg-accent"
                        onSelect={() => {
                          trackSearchResultClicked({
                            query: trimmedQuery,
                            media_id: movie.id,
                            media_type: resolveMediaType(movie),
                            title: movie.title,
                            position: index,
                          })
                          goTo(href)
                        }}
                        onMouseEnter={() => router.prefetch(href)}
                        onFocus={() => router.prefetch(href)}
                      >
                        <div className="flex w-full min-w-0 flex-nowrap items-center gap-3 overflow-hidden">
                          <ResultThumb movie={movie} />
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <p className="truncate text-sm font-medium">
                              <HighlightedText
                                text={movie?.title ?? ''}
                                query={trimmedQuery}
                              />
                            </p>
                            {(year || imdbRating || rating || showOriginal) && (
                              <p className="truncate text-xs text-muted-foreground">
                                {showOriginal && (
                                  <span className="italic">
                                    {movie.original_title}
                                  </span>
                                )}
                                {showOriginal &&
                                  (year || imdbRating || rating) &&
                                  ' • '}
                                {year}
                                {year && (imdbRating || rating) && ' • '}
                                {imdbRating ? (
                                  <>
                                    <span className="rounded-[2px] bg-[#f5c518] px-1 align-middle text-[9px] font-bold text-black">
                                      IMDb
                                    </span>{' '}
                                    {imdbRating}
                                  </>
                                ) : (
                                  rating && (
                                    <>
                                      {rating}★
                                      {votes && (
                                        <span className="text-muted-foreground/80">
                                          {' '}
                                          · {votes}
                                        </span>
                                      )}
                                    </>
                                  )
                                )}
                              </p>
                            )}
                            {movie?.overview && (
                              <p className="line-clamp-2 text-xs leading-snug text-muted-foreground/90">
                                {movie.overview}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            {movie?.media_type && (
                              <Chip
                                variant="neutral"
                                size="sm"
                                className="capitalize"
                              >
                                {movie.media_type}
                              </Chip>
                            )}
                            {movie?.adult && (
                              <Chip variant="danger" size="sm">
                                18+
                              </Chip>
                            )}
                          </div>
                        </div>
                      </CommandItem>
                    )
                  })}
              </CommandGroup>
              {showShortcuts && <CommandSeparator />}
              {showShortcuts && (
                <CommandGroup heading="Shortcuts...">
                  <CommandItem
                    className="cursor-pointer"
                    onSelect={() => {
                      trackCommandShortcutUsed({ shortcut: 'movies' })
                      goTo(`/movies`)
                    }}
                  >
                    <Icons.playIcon className="mr-2 size-4" />
                    Movies
                  </CommandItem>
                  <CommandItem
                    className="cursor-pointer"
                    onSelect={() => {
                      trackCommandShortcutUsed({ shortcut: 'series' })
                      goTo(`/tv-shows`)
                    }}
                  >
                    <Tv className="mr-2 size-4" />
                    Series
                  </CommandItem>
                  <CommandItem
                    className="cursor-pointer"
                    onSelect={() => {
                      trackCommandShortcutUsed({ shortcut: 'home' })
                      goTo(`/`)
                    }}
                  >
                    <Home className="mr-2 size-4" />
                    Home
                  </CommandItem>
                  {/* The palette is the fastest route to anywhere on this site for
                the people who use it most, which makes it the one place the
                plans should not be missing from. Supporters get the same row
                pointing at the same page, worded as their plan rather than a
                pitch — see FooterSupportCard for the rest of that promise. */}
                  <CommandItem
                    className="cursor-pointer"
                    onSelect={() => {
                      if (!supporter)
                        trackSupportCtaClicked({ surface: 'command_menu' })
                      goTo(`/support`)
                    }}
                  >
                    <Heart className="mr-2 size-4" />
                    <div className="flex flex-col">
                      <span>{supporter ? 'Your plan' : 'Support Reely'}</span>
                      <span className="text-xs text-muted-foreground">
                        {supporter
                          ? 'Manage or change your supporter membership'
                          : `From $${SUPPORT_PRICES.monthly} a month · keeps the site free`}
                      </span>
                    </div>
                  </CommandItem>
                  <CommandItem
                    className="cursor-pointer"
                    onSelect={() => {
                      trackCommandShortcutUsed({ shortcut: 'portfolio' })
                      runCommand(() =>
                        window.open(siteConfig.author.website, '_blank')
                      )
                    }}
                  >
                    <div className="flex items-center gap-4">
                      <Avatar>
                        <AvatarImage alt="" src="/personal-logo.webp" />
                        <AvatarFallback>G</AvatarFallback>
                      </Avatar>
                      Portfolio
                    </div>
                  </CommandItem>
                  {COMPANION_APPS.map((app) => {
                    const AppIcon = APP_ICONS[app.slug]
                    return (
                      <CommandItem
                        key={app.slug}
                        className="cursor-pointer"
                        onSelect={() => {
                          trackCommandShortcutUsed({ shortcut: app.slug })
                          runCommand(() => openStoreListing(app))
                        }}
                      >
                        <div className="flex items-center gap-3">
                          <AppIcon className="size-9" />
                          <div className="flex flex-col">
                            <span>{app.name}</span>
                            <span className="text-xs text-muted-foreground">
                              {app.tagline} · {storesLabel(app)}
                            </span>
                          </div>
                        </div>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              )}
              {showShortcuts && <CommandSeparator />}
            </>
          )}
        </CommandList>
        <div
          className="hidden shrink-0 items-center justify-between gap-2 border-t bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground sm:flex"
          aria-hidden
        >
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="rounded border bg-background px-1 font-mono">
                ↑↓
              </kbd>
              navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border bg-background px-1 font-mono">
                ↵
              </kbd>
              open
            </span>
          </div>
          <span className="flex items-center gap-1">
            <kbd className="rounded border bg-background px-1 font-mono">
              esc
            </kbd>
            close
          </span>
        </div>
      </CommandDialog>
    </>
  )
}
