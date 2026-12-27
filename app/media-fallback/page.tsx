'use client'

import React from 'react'
import { useQuery } from '@tanstack/react-query'

import type { Credit } from '@/types/credit'
import { MultiMovieDetailsRequestProps } from '@/types/movie-details'
import { MultiSeriesDetailsRequestProps } from '@/types/series-details'
import { getJson } from '@/lib/api-client'
import { HERO_BACKING_ATTR } from '@/lib/hero-preload'
import { readInlinePayload } from '@/lib/inline-payload'
import { getMediaCrawlerImageUrl } from '@/lib/media'
import { mediaDescription } from '@/lib/seo-description'
import { mediaDocHeading, mediaHeading } from '@/lib/seo-title'
import { useLocationPathname } from '@/hooks/use-location-pathname'
import { useServedMetadata } from '@/hooks/use-served-metadata'
import { useShownError } from '@/hooks/use-shown-error'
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

// The detail hero with nothing loaded into it yet, not a slab standing in for
// one. 100svh, not 70vh: the hero is exactly one small-viewport height, so a
// 70vh skeleton collapsed by ~30% the moment the real hero landed on a tail id.
// The column copies DetailsHero's own box (container, gutters, bottom padding
// that clears the install prompt) and holds a bar where each line will land, so
// the page fills in where it stands instead of replacing a grey rectangle; the
// backdrop then fades up behind it (see BlurredImage's intro branch).
function MediaFallbackSkeleton() {
  return (
    <section
      aria-busy
      aria-label="Loading"
      className="relative isolate w-full overflow-hidden"
      style={{ height: '100svh' }}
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
      <div className="relative container h-full max-w-(--breakpoint-2xl)">
        <div
          aria-hidden
          className="absolute inset-0 flex animate-pulse flex-col justify-end px-5 pt-20 pb-28 motion-reduce:animate-none sm:px-8 lg:pb-24"
        >
          <div className="flex w-full max-w-3xl flex-col items-start gap-3">
            <div className="mb-1 h-7" />
            <div className="h-14 w-3/4 max-w-md rounded-lg bg-white/10 sm:h-20" />
            <div className="h-6 w-56 rounded-full bg-white/10" />
            <div className="h-4 w-full max-w-2xl rounded bg-white/10" />
            <div className="h-4 w-5/6 max-w-xl rounded bg-white/10" />
            <div className="mt-3 flex w-full items-center gap-3">
              <div className="h-12 w-full rounded-full bg-white/15 sm:w-40" />
              <div className="hidden size-12 rounded-full bg-white/10 sm:block" />
              <div className="hidden size-12 rounded-full bg-white/10 sm:block" />
              <div className="hidden size-12 rounded-full bg-white/10 sm:block" />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
