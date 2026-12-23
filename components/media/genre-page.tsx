import React from 'react'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { discoverMovies, discoverSeries } from '@/services/discover'

import { FilterParams } from '@/types/filter'
import { MediaResponse } from '@/types/media'
import { siteConfig } from '@/config/site'
import { newReleaseWindow } from '@/lib/countries'
import { genreIntro } from '@/lib/genre-intro'
import {
  findMovieGenreBySlug,
  findTvGenreBySlug,
  GenreWithSlug,
  MOVIE_GENRES_WITH_SLUG,
  TV_GENRES_WITH_SLUG,
} from '@/lib/genres'
import { toListEntries } from '@/lib/media'
import { withSiteSocial } from '@/lib/page-metadata'
import { genreDescription } from '@/lib/seo-description'
import { hubDocHeading } from '@/lib/seo-title'
import {
  breadcrumbJsonLd,
  collectionPageJsonLd,
  itemListJsonLd,
  JsonLd,
} from '@/lib/structured-data'
import { DiscoverGrid } from '@/components/media/discover-grid'
import {
  HubHeading,
  HubSection,
  HubSiblingNav,
} from '@/components/media/hub-parts'
import { SectionErrorBoundary } from '@/components/section-error-boundary'

// One config per media type drives the two genre landing routes. The routes
// themselves keep only the load-bearing static-config exports (`revalidate`,
// `dynamicParams`) that Next must read as literals — everything else delegates
// here so the SEO/JSON-LD/markup can't drift between movies and TV.
export interface GenrePageConfig {
  mediaType: 'movie' | 'tv'
  basePath: string // '/movies' | '/tv-shows'
  sectionLabel: string // 'Movies' | 'TV Shows'
  bodyPlural: string // 'movies' | 'TV shows'
  navLabel: string // 'Movie genres' | 'TV genres'
  genres: GenreWithSlug[]
  findBySlug: (slug: string) => GenreWithSlug | undefined
  discover: (filterParams: FilterParams) => Promise<MediaResponse>
  metaDescription: (genreName: string) => string
}

export const MOVIE_GENRE_PAGE_CONFIG: GenrePageConfig = {
  mediaType: 'movie',
  basePath: '/movies',
  sectionLabel: 'Movies',
  bodyPlural: 'movies',
  navLabel: 'Movie genres',
  genres: MOVIE_GENRES_WITH_SLUG,
  findBySlug: findMovieGenreBySlug,
  discover: discoverMovies,
  metaDescription: (name) => genreDescription(name, 'movie'),
}

export const TV_GENRE_PAGE_CONFIG: GenrePageConfig = {
  mediaType: 'tv',
  basePath: '/tv-shows',
  sectionLabel: 'TV Shows',
  bodyPlural: 'TV shows',
  navLabel: 'TV genres',
  genres: TV_GENRES_WITH_SLUG,
  findBySlug: findTvGenreBySlug,
  discover: discoverSeries,
  metaDescription: (name) => genreDescription(name, 'series'),
}

export function genreStaticParams(config: GenrePageConfig) {
  return config.genres.map((genre) => ({ slug: genre.slug }))
}

export async function genreMetadata(
  config: GenrePageConfig,
  slug: string
): Promise<Metadata> {
  const genre = config.findBySlug(slug)
  if (!genre) return {}

  const heading = `${genre.name} ${config.sectionLabel}`
  const title = hubDocHeading(heading, 'Where to Watch')
  const description = config.metaDescription(genre.name)
  const canonical = `${config.basePath}/genre/${slug}`

  return withSiteSocial({
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title: `${heading} — ${siteConfig.name}`,
      description,
      url: `${siteConfig.websiteURL}${canonical}`,
    },
  })
}

/** Two full rows from `lg` up, one swipe row below it. */
const NEW_TITLES = 10

const EMPTY_PAGE = { page: 1, results: [], total_pages: 0, total_results: 0 }

/**
 * The genre's titles out in the last four months or the next one, without the
 * ones the popular grid right below opens with.
 */
const newTitles = async (
  config: GenrePageConfig,
  genreId: number,
  popular: MediaResponse['results']
) => {
  // Prerendered once per deploy: the window is the build's, never a visitor's.
  const { from, to } = newReleaseWindow(Date.now())
  const window: FilterParams =
    config.mediaType === 'tv'
      ? { 'first_air_date.gte': from, 'first_air_date.lte': to }
      : { 'primary_release_date.gte': from, 'primary_release_date.lte': to }
  // Two pages: half of page one can already be in the popular grid.
  const pages = await Promise.all(
    [1, 2].map((page) =>
      config
        .discover({
          ...window,
          with_genres: String(genreId),
          sort_by: 'popularity.desc',
          page,
        })
        .catch(() => EMPTY_PAGE)
    )
  )
  const seen = new Set(popular.map((item) => item.id))
  return pages
    .flatMap((page) => page.results ?? [])
    .filter((item) => {
      // No synopsis makes an empty page, the kind Google leaves out.
      if (!item.poster_path || !item.overview?.trim() || seen.has(item.id))
        return false
      seen.add(item.id)
      return true
    })
    .slice(0, NEW_TITLES)
}

export async function GenrePage({
  config,
  slug,
}: {
  config: GenrePageConfig
  slug: string
}) {
  const genre = config.findBySlug(slug)
  if (!genre) notFound()

  // Fail soft: a TMDB hiccup at build shouldn't break the deploy — ship an
  // empty page and let the client grid refetch on mount.
  const initialData = await config
    .discover({
      with_genres: String(genre.id),
      sort_by: 'popularity.desc',
    })
    .catch(() => EMPTY_PAGE)
  const fresh = await newTitles(config, genre.id, initialData?.results ?? [])

  const heading = `${genre.name} ${config.sectionLabel}`
  const canonicalPath = `${config.basePath}/genre/${slug}`
  const url = `${siteConfig.websiteURL}${canonicalPath}`
  const entries = toListEntries(initialData?.results ?? [], config.mediaType)
  const description = genreIntro(
    genre.name,
    config.bodyPlural,
    entries.map((e) => e.name),
    initialData?.total_results,
    toListEntries(fresh, config.mediaType).map((e) => e.name)
  )

  return (
    <section className="container h-full py-20 lg:py-36">
      <JsonLd
        data={collectionPageJsonLd({ name: heading, description, url })}
      />
      <JsonLd
        data={itemListJsonLd(entries, { name: heading, url: canonicalPath })}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', url: '/' },
          { name: config.sectionLabel, url: config.basePath },
          { name: genre.name, url: canonicalPath },
        ])}
      />

      <div className="mb-6 space-y-2">
        <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">
          {heading}
        </h1>
        <p className="max-w-2xl wrap-anywhere text-muted-foreground">
          {description}
        </p>
      </div>

      {/* Sibling-genre nav — discoverability + internal linking for SEO. */}
      <HubSiblingNav
        label={config.navLabel}
        siblings={config.genres.map((g) => ({
          href: `${config.basePath}/genre/${g.slug}`,
          label: g.name,
          isCurrent: g.slug === slug,
        }))}
      />

      <HubSection
        id="new-releases"
        title="New and coming soon"
        items={fresh}
        mediaType={config.mediaType}
        swipe
      />

      <HubHeading id="most-popular" title="Most popular" />
      {/* Genre infinite-scroll paginates through the Worker API; a failure
          there should leave the genre nav above it intact. */}
      <SectionErrorBoundary
        section={`${config.mediaType}_genre_grid`}
        title="This genre didn't load"
      >
        <DiscoverGrid
          mediaType={config.mediaType}
          filters={{
            with_genres: String(genre.id),
            sort_by: 'popularity.desc',
          }}
          cacheKey={['genre', genre.id]}
          initialData={initialData}
          emptyMessage="Nothing here yet — try another genre."
        />
      </SectionErrorBoundary>
    </section>
  )
}
