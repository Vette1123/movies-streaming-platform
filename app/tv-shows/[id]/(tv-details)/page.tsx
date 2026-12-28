import React from 'react'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getHeroPlaceholder } from '@/services/hero-placeholder'
import { getSeasonEpisodes } from '@/services/season-details'
import {
  getAllTimeTopRatedSeries,
  getLatestTrendingSeries,
  getPopularSeries,
  getSeriesDetailsById,
  populateSeriesDetailsPageData,
} from '@/services/series'

import { PageDetailsProps } from '@/types/page-details'
import { castNames } from '@/lib/credits'
import {
  carriesOpeningSeason,
  OPENING_SEASON,
  OPENING_SEASON_MAX,
  seasonPayloadPath,
} from '@/lib/inline-payload'
import { getMediaCrawlerImageUrl } from '@/lib/media'
import { buildDetailsMetadata, buildMediaStaticParams } from '@/lib/media-page'
import { notFoundOrThrow } from '@/lib/not-found'
import { linkablePersonIds } from '@/lib/person-links'
import { getMediaRatings } from '@/lib/ratings'
import { episodeLines } from '@/lib/seo-facts'
import {
  breadcrumbJsonLd,
  JsonLd,
  seriesTrailerJsonLd,
  tvSeriesJsonLd,
} from '@/lib/structured-data'
import { InlinePayload } from '@/components/inline-payload'
import { DetailsPageTransition } from '@/components/media/details-page-transition'
import { SeriesDetailsContent } from '@/components/series/details-content'
import { SeriesDetailsHero } from '@/components/series/details-hero'
import { SeriesPlaybackProvider } from '@/components/series/playback-context'

// 24h: series metadata is essentially static and CI redeploys twice daily,
// repopulating the cache with fresh data. A shorter window buys no freshness —
// the site is a static export, so an expired entry can't be revalidated in
// place anyway; the redeploy is the refresh.
export const revalidate = 86400

// Pre-render the most popular series pages at build time so they ship as static
// assets, matched by Cloudflare BEFORE the Worker is invoked — zero CPU, and not
// even counted against the free plan's request cap.
//
// `dynamicParams` is false because `output: 'export'` requires it. Ids outside
// this set are not lost: cloudflare/worker.js serves them from the exported
// shell with real metadata injected (see the migration spec). That path costs
// one TMDB fetch instead of the 0.4-1.0s React re-render it used to cost on
// EVERY hit — which is what was killing 25-40% of all Worker invocations.
// Fail-soft to [] so a TMDB hiccup at build never breaks the deploy.
export const dynamicParams = false

export function generateStaticParams() {
  return buildMediaStaticParams({
    popular: getPopularSeries,
    topRated: getAllTimeTopRatedSeries,
    trending: getLatestTrendingSeries,
  })
}

export async function generateMetadata(
  props: PageDetailsProps
): Promise<Metadata> {
  const params = await props.params
  const id = params.id

  let seriesDetails
  try {
    seriesDetails = await getSeriesDetailsById(id)
  } catch (error) {
    notFoundOrThrow(error)
  }
  if (!seriesDetails?.id) notFound()

  return buildDetailsMetadata({
    id,
    title: seriesDetails.name,
    releaseDate: seriesDetails.first_air_date,
    overview: seriesDetails.overview,
    backdropPath: seriesDetails.backdrop_path,
    posterPath: seriesDetails.poster_path,
    genres: seriesDetails.genres,
    basePath: '/tv-shows',
    ogType: 'video.tv_show',
    keywordsTail: ['tv series', 'episodes'],
    ogReleaseDate: seriesDetails.first_air_date || undefined,
  })
}

const TVSeries = async (props: PageDetailsProps) => {
  const params = await props.params
  let result
  try {
    result = await populateSeriesDetailsPageData(params?.id)
  } catch (error) {
    notFoundOrThrow(error)
  }
  const {
    seriesDetails,
    seriesCredits,
    seriesCrew,
    similarSeries,
    recommendedSeries,
    trailerKey,
    trailerPublishedAt,
    logoPath,
  } = result!
  if (!seriesDetails?.id) notFound()

  const [blurDataURL, openingSeason] = await Promise.all([
    getHeroPlaceholder(seriesDetails.backdrop_path),
    // A TMDB hiccup costs the page its list, never the build.
    getSeasonEpisodes(seriesDetails.id, OPENING_SEASON).catch(() => null),
  ])
  // A long season stays with the API, but its first episodes are still named in
  // the text: 131 of 799 series pages are that long (2026-12-29).
  const openingEpisodes = episodeLines(
    openingSeason?.episodes.slice(0, OPENING_SEASON_MAX)
  )

  // Which of the names this page prints have a page on this site. Resolved on
  // the server so the client only ever receives the handful that do.
  const linkedPersonIds = await linkablePersonIds(
    [...seriesCredits.cast, ...seriesCrew].map((person) => person.id)
  )

  const schemaInput = {
    id: seriesDetails.id,
    name: seriesDetails.name,
    alternateNames: seriesDetails.aka,
    description: seriesDetails.overview,
    firstAirDate: seriesDetails.first_air_date,
    lastAirDate: seriesDetails.last_air_date,
    numberOfSeasons: seriesDetails.number_of_seasons,
    numberOfEpisodes: seriesDetails.number_of_episodes,
    genres: seriesDetails.genres?.map((g) => g.name),
    imageUrl: getMediaCrawlerImageUrl(
      seriesDetails.backdrop_path,
      seriesDetails.poster_path
    ),
    tagline: seriesDetails.tagline,
    cast: castNames(seriesCredits),
    creators: seriesDetails.created_by?.map((person) => person.name),
    trailerKey,
    trailerPublishedAt,
    originalLanguage: seriesDetails.original_language,
    countries: seriesDetails.origin_country,
    status: seriesDetails.status,
    imdbId: seriesDetails.imdb_id ?? seriesDetails.external_ids?.imdb_id,
  }
  const jsonLd = tvSeriesJsonLd(schemaInput)
  const trailerLd = seriesTrailerJsonLd(schemaInput)

  // The four ratings, resolved here because this page is a server component:
  // the content component it renders is in the client graph (the fallback
  // shell imports it), and an async component there is React error #482.
  const ratings = await getMediaRatings({
    imdbId: seriesDetails.imdb_id ?? seriesDetails.external_ids?.imdb_id,
    imdbRating: seriesDetails.imdbRating,
    tmdbAverage: seriesDetails.vote_average,
    tmdbVotes: seriesDetails.vote_count,
  })

  return (
    <DetailsPageTransition>
      <header className="relative">
        <JsonLd data={jsonLd} />
        {trailerLd && <JsonLd data={trailerLd} />}
        <JsonLd
          data={breadcrumbJsonLd([
            { name: 'Home', url: '/' },
            { name: 'TV Shows', url: '/tv-shows' },
            { name: seriesDetails.name, url: `/tv-shows/${seriesDetails.id}` },
          ])}
        />
        {openingSeason && carriesOpeningSeason(seriesDetails.seasons) && (
          <InlinePayload
            path={seasonPayloadPath(seriesDetails.id, OPENING_SEASON)}
            data={openingSeason}
          />
        )}
        {/* Client provider around both halves: the episode list asks for
            playback, the hero owns the embed. Server children pass straight
            through, so the page stays server-rendered. */}
        <SeriesPlaybackProvider>
          <SeriesDetailsHero
            series={{ ...seriesDetails, ratings }}
            trailerKey={trailerKey}
            logoPath={logoPath}
            blurDataURL={blurDataURL}
          />
          <SeriesDetailsContent
            series={{ ...seriesDetails, ratings }}
            seriesCredits={seriesCredits}
            seriesCrew={seriesCrew}
            similarSeries={similarSeries}
            recommendedSeries={recommendedSeries}
            linkedPersonIds={linkedPersonIds}
            ratings={ratings}
            openingEpisodes={openingEpisodes}
          />
        </SeriesPlaybackProvider>
      </header>
    </DetailsPageTransition>
  )
}

export default TVSeries
