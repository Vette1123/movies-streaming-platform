'use client'

import React from 'react'
import { useQuery } from '@tanstack/react-query'

import type { Credit } from '@/types/credit'
import { MultiMovieDetailsRequestProps } from '@/types/movie-details'
import { MultiSeriesDetailsRequestProps } from '@/types/series-details'
import { getJson } from '@/lib/api-client'
import {
  HERO_ACTION,
  HERO_ACTION_CAPTION,
  HERO_ACTION_ROW,
  HERO_COPY_COLUMN,
  HERO_END,
  HERO_FACTS_ROW,
  HERO_OVERVIEW_TEXT,
  HERO_TAGLINE_TEXT,
  heroBox,
} from '@/lib/hero-box'
import { HERO_BACKING_ATTR } from '@/lib/hero-preload'
import { readInlinePayload } from '@/lib/inline-payload'
import { getMediaCrawlerImageUrl } from '@/lib/media'
import { mediaDescription } from '@/lib/seo-description'
import { mediaDocHeading, mediaHeading } from '@/lib/seo-title'
import { cn } from '@/lib/utils'
import { useLocationPathname } from '@/hooks/use-location-pathname'
import { useServedMetadata } from '@/hooks/use-served-metadata'
import { useShownError } from '@/hooks/use-shown-error'
import { HERO_TITLE_TEXT } from '@/components/header/hero-wordmark'
import { MoviesDetailsContent } from '@/components/media/details-content'
import { MovieDetailsHero } from '@/components/media/details-hero'
import { PageUnavailable } from '@/components/media/page-unavailable'
import { SeriesDetailsContent } from '@/components/series/details-content'
import { SeriesDetailsHero } from '@/components/series/details-hero'
import { SeriesPlaybackProvider } from '@/components/series/playback-context'

// The shell for detail ids the build did not prerender.
//
// cloudflare/worker.js serves THIS page's exported HTML for /movies/<id> and
// /tv-shows/<id> when no static asset matches, after injecting the real title,
// OG tags and JSON-LD into its <head> — so crawlers and unfurlers see correct
// metadata while the browser paints the same components a prerendered page
// uses. Reaching /media-fallback directly is not meaningful, hence noindex.
//
// It exists because the alternative — letting Next render these on the server —
// is what was killing the site: every such request re-rendered React on the
// Worker against a 10ms CPU budget.

type Payload = MultiMovieDetailsRequestProps | MultiSeriesDetailsRequestProps

const isSeries = (
  payload: Payload
): payload is MultiSeriesDetailsRequestProps =>
  'seriesDetails' in payload && Boolean(payload.seriesDetails)

// /movies/550 -> { type: 'movie', id: '550' }. Read from the URL rather than a
// route param, because this page is served under a path it does not own.
function parseLocation(
  pathname: string
): { type: 'movie' | 'tv'; id: string } | null {
  const match = pathname.match(/^\/(movies|tv-shows)\/(\d+)/)
  if (!match) return null
  return { type: match[1] === 'tv-shows' ? 'tv' : 'movie', id: match[2] }
}

/** The head this page would have had if the build had prerendered it. */
function servedMetadata(payload?: Payload) {
  if (!payload) return null
  const details = isSeries(payload)
    ? payload.seriesDetails
    : payload.movieDetails
  const name = isSeries(payload)
    ? payload.seriesDetails.name
    : payload.movieDetails.title
  if (!name) return null
  const released = isSeries(payload)
    ? payload.seriesDetails.first_air_date
    : payload.movieDetails.release_date
  const year = (released || '').slice(0, 4)
  const kind = isSeries(payload) ? ('series' as const) : ('movie' as const)
  return {
    title: mediaHeading({ title: name, year, kind }),
    docHeading: mediaDocHeading({ title: name, year, kind, trailer: false }),
    description: mediaDescription({
      title: name,
      year,
      kind,
      genres: details.genres?.map((genre) => genre.name),
      overview: details.overview,
    }),
    image:
      getMediaCrawlerImageUrl(details.backdrop_path, details.poster_path) ??
      undefined,
    ogType: kind === 'series' ? 'video.tv_show' : 'video.movie',
  }
}

/**
 * A browser may replay an answer from before 2026-12-22 for up to an hour, and
 * its crew is all ~300 people. Only an answer that names its linked people has
 * the short list.
 */
const trimmedCrew = (payload: Payload, crew: Credit['crew']) =>
  payload.linkedPersonIds ? crew : undefined

export default function MediaFallbackPage() {
  const pathname = useLocationPathname()
  const target = React.useMemo(() => parseLocation(pathname), [pathname])

  const query = useQuery<Payload>({
    queryKey: ['media-fallback', target?.type, target?.id],
    enabled: Boolean(target),
    staleTime: 60 * 60 * 1000,
    // A rendering crawler and a search visitor get the payload inlined by the
    // Worker, so the page costs one invocation instead of two
    // (lib/inline-payload.ts). Read in the query, after mount: the exported
    // shell hydrates as the skeleton either way.
    queryFn: () => {
      const path = `/api/media/${target!.type}/${target!.id}`
      return readInlinePayload<Payload>(path) ?? getJson<Payload>(path)
    },
  })
  const { data, isFetching, refetch } = query
  const failure = useShownError(query)

  // What the Worker wrote into the head is gone by the time this runs —
  // React re-rendered it from the SHELL's metadata on hydration, which is
  // `noindex, nofollow` and a canonical pointing at the homepage. Googlebot
  // renders JS, so that is what it filed. See hooks/use-served-metadata.ts.
  useServedMetadata(React.useMemo(() => servedMetadata(data), [data]))

  if (failure) {
    return (
      <PageUnavailable
        error={failure}
        what="title"
        missing={{
          title: 'This title is not here',
          description:
            'The link is wrong, or the title was removed from TMDB, where the titles on Reely come from.',
        }}
        retrying={isFetching}
        onRetry={() => void refetch()}
      />
    )
  }

  if (!data)
    return (
      <div className="shell-reserve">
        <MediaFallbackSkeleton />
      </div>
    )

  if (isSeries(data)) {
    return (
      <header className="relative">
        <SeriesPlaybackProvider>
          <SeriesDetailsHero
            series={data.seriesDetails}
            trailerKey={data.trailerKey}
            logoPath={data.logoPath}
            titleUp
          />
          <SeriesDetailsContent
            series={data.seriesDetails}
            seriesCredits={data.seriesCredits}
            seriesCrew={trimmedCrew(data, data.seriesCrew)}
            linkedPersonIds={data.linkedPersonIds}
            similarSeries={data.similarSeries}
            recommendedSeries={data.recommendedSeries}
          />
        </SeriesPlaybackProvider>
      </header>
    )
  }

  return (
    <header className="relative">
      <MovieDetailsHero
        movie={data.movieDetails}
        trailerKey={data.trailerKey}
        logoPath={data.logoPath}
        titleUp
      />
      <MoviesDetailsContent
        movie={data.movieDetails}
        movieCredits={data.movieCredits}
        movieCrew={trimmedCrew(data, data.movieCrew)}
        linkedPersonIds={data.linkedPersonIds}
        similarMovies={data.similarMovies}
        recommendedMovies={data.recommendedMovies}
      />
    </header>
  )
}

// The detail hero before its data, not a slab standing in for one: the same box,
// column and type (lib/hero-box.ts), so the page fills in where it stands. The
// backdrop then fades up behind it (see BlurredImage's intro branch).
//
// The title, tagline, facts and synopsis are not placeholders. The Worker writes them
// into the marked elements on every request, so they are read at first paint
// instead of after hydration. React is handed an empty string for each and does
// not look inside, which is why the words survive hydration without an error.
const WRITTEN_BY_WORKER = {
  suppressHydrationWarning: true,
  dangerouslySetInnerHTML: { __html: '' },
}
const BAR = 'animate-pulse bg-white/10 motion-reduce:animate-none'

// The circles beside Play. They do nothing until React runs, so they are bars in
// the real row's shape, which is what keeps the synopsis above them in place:
// the row is the same height with a trailer or without (HERO_ACTION_ROW).
const ACTIONS = ['trailer', 'save', 'rate', 'watched', 'share', 'card']

function MediaFallbackSkeleton() {
  const box = heroBox(false)
  return (
    <section
      className="relative isolate w-full overflow-hidden"
      style={box.section}
    >
      <div
        {...{ [HERO_BACKING_ATTR]: '' }}
        className="absolute inset-0 bg-slate-900"
        aria-hidden
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-linear-to-t from-background via-background/55 via-40% to-black/30"
      />
      <div className="relative container max-w-(--breakpoint-2xl)">
        <div className={cn(HERO_COPY_COLUMN, box.copyClass)} style={box.copy}>
          <div className="flex w-full max-w-3xl flex-col items-start">
            <div aria-hidden className="mb-3 h-7" />
            {/* eslint-disable-next-line jsx-a11y/heading-has-content -- the Worker writes it */}
            <h1
              data-shell-text="title"
              dir="auto"
              className={cn(HERO_TITLE_TEXT, 'w-full')}
              {...WRITTEN_BY_WORKER}
            />
            <p
              data-shell-text="tagline"
              dir="auto"
              className={cn(HERO_TAGLINE_TEXT, 'empty:hidden')}
              {...WRITTEN_BY_WORKER}
            />
            <div
              data-shell-text="facts"
              className={HERO_FACTS_ROW}
              {...WRITTEN_BY_WORKER}
            />
            <p
              data-shell-text="overview"
              dir="auto"
              className={HERO_OVERVIEW_TEXT}
              {...WRITTEN_BY_WORKER}
            />
            <div aria-hidden className={HERO_ACTION_ROW}>
              <div
                className={cn(BAR, 'h-11 w-full rounded-full sm:w-44 lg:w-60')}
              />
              {ACTIONS.map((action) => (
                <div key={action} className={HERO_ACTION}>
                  <div
                    className={cn(
                      BAR,
                      'size-11 rounded-full',
                      // The one with its name beside it from md up.
                      action === 'trailer' && 'md:w-33'
                    )}
                  />
                  <span className={cn(HERO_ACTION_CAPTION, 'sm:hidden')}>
                    &nbsp;
                  </span>
                </div>
              ))}
            </div>
          </div>
          <span {...HERO_END} />
        </div>
      </div>
    </section>
  )
}
