import React from 'react'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'

import type { MediaResponse } from '@/types/media'
import { siteConfig } from '@/config/site'
import {
  COUNTRIES,
  countryHub,
  countryIntro,
  findCountryBySlug,
  newReleaseWindow,
  type Country,
} from '@/lib/countries'
import { toListEntries } from '@/lib/media'
import { withSiteSocial } from '@/lib/page-metadata'
import { hubDocHeading } from '@/lib/seo-title'
import {
  breadcrumbJsonLd,
  collectionPageJsonLd,
  itemListJsonLd,
  JsonLd,
} from '@/lib/structured-data'
import { HubSiblingNav, PosterGrid } from '@/components/media/hub-parts'
import type { YearPageConfig } from '@/components/media/year-page'

/**
 * "Thai TV shows": a country, as a page, newest titles first.
 *
 * The new grid is the point. A series from Bangkok or Chengdu never reaches a
 * worldwide popular list, so before this page nothing on the site linked to it,
 * and those are the titles people arrive looking for (see lib/countries.ts).
 */
export type CountryPageConfig = Pick<
  YearPageConfig,
  'mediaType' | 'basePath' | 'sectionLabel' | 'discover'
>

export const countryStaticParams = () => COUNTRIES.map(({ slug }) => ({ slug }))

const countryPath = (config: CountryPageConfig, slug: string) =>
  `${config.basePath}/country/${slug}`

const headingFor = (config: CountryPageConfig, country: Country) =>
  `${country.adjective} ${config.sectionLabel}`

const descriptionFor = (config: CountryPageConfig, country: Country) => {
  const kind = config.mediaType === 'tv' ? 'TV shows and dramas' : 'movies'
  return `New and popular ${country.adjective} ${kind}, with release dates, cast, ratings, trailers and where to watch each one.`
}

export const countryMetadata = (
  config: CountryPageConfig,
  slug: string
): Metadata => {
  const country = findCountryBySlug(slug)
  if (!country) return {}
  const canonical = countryPath(config, slug)
  const heading = headingFor(config, country)
  const description = descriptionFor(config, country)
  return withSiteSocial({
    title: hubDocHeading(heading, 'New Releases & Where to Watch'),
    description,
    alternates: { canonical },
    openGraph: {
      title: `${heading} on ${siteConfig.name}`,
      description,
      url: `${siteConfig.websiteURL}${canonical}`,
    },
  })
}

/** Two TMDB pages, like the year hubs. */
const PAGES = [1, 2]

// News and talk run daily and would fill the TV grid with programmes nobody looks up.
const NEWS_AND_TALK = '10763,10767'

type Results = MediaResponse['results']

// Fail soft, like every other prerendered list: a TMDB hiccup at build ships a
// thinner page, never a broken deploy.
const discoverPages = async (
  config: CountryPageConfig,
  filters: Record<string, string>
): Promise<Results> => {
  const responses = await Promise.allSettled(
    PAGES.map((page) => config.discover({ ...filters, page }))
  )
  const seen = new Set<number>()
  return responses
    .flatMap((response) =>
      response.status === 'fulfilled' ? (response.value?.results ?? []) : []
    )
    .filter((item) => {
      if (!item.poster_path || seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
}

const Section = ({
  id,
  title,
  items,
  mediaType,
}: {
  id: string
  title: string
  items: Results
  mediaType: 'movie' | 'tv'
}) =>
  items.length === 0 ? null : (
    <section aria-labelledby={id} className="mb-12">
      <h2 id={id} className="mb-4 text-xl font-semibold lg:text-2xl">
        {title}
      </h2>
      <PosterGrid items={items} mediaType={mediaType} />
    </section>
  )

export async function CountryPage({
  config,
  slug,
}: {
  config: CountryPageConfig
  slug: string
}) {
  const country = findCountryBySlug(slug)
  if (!country) notFound()

  const { mediaType, basePath, sectionLabel } = config
  const origin = {
    with_origin_country: country.code,
    ...(mediaType === 'tv' ? { without_genres: NEWS_AND_TALK } : {}),
  }
  const dateField =
    mediaType === 'tv' ? 'first_air_date' : 'primary_release_date'
  // Prerendered once per deploy: the window is the build's, never a visitor's.
  const { from, to } = newReleaseWindow(Date.now())

  const [fresh, everything] = await Promise.all([
    discoverPages(config, {
      ...origin,
      [`${dateField}.gte`]: from,
      [`${dateField}.lte`]: to,
      sort_by: 'popularity.desc',
    }),
    discoverPages(config, { ...origin, sort_by: 'vote_count.desc' }),
  ])
  const freshIds = new Set(fresh.map((item) => item.id))
  const popular = everything.filter((item) => !freshIds.has(item.id))

  const heading = headingFor(config, country)
  const canonicalPath = countryPath(config, slug)
  const freshEntries = toListEntries(fresh, mediaType)
  const entries = [...freshEntries, ...toListEntries(popular, mediaType)]
  const description = countryIntro(
    // "New Thai movies include …", where the <h1> says "Thai Movies".
    countryHub(mediaType, country.code)?.text ?? heading,
    freshEntries.map((entry) => entry.name),
    descriptionFor(config, country)
  )

  return (
    <section className="container h-full py-20 lg:py-36">
      <JsonLd
        data={collectionPageJsonLd({
          name: heading,
          description,
          url: `${siteConfig.websiteURL}${canonicalPath}`,
        })}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', url: '/' },
          { name: sectionLabel, url: basePath },
          { name: country.name, url: canonicalPath },
        ])}
      />
      <JsonLd
        data={itemListJsonLd(entries, { name: heading, url: canonicalPath })}
      />

      <div className="mb-6 space-y-2">
        <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">
          {heading}
        </h1>
        <p className="max-w-2xl wrap-anywhere text-muted-foreground">
          {description}
        </p>
      </div>

      <HubSiblingNav
        label={`${sectionLabel} by country`}
        siblings={COUNTRIES.map((sibling) => ({
          href: countryPath(config, sibling.slug),
          label: sibling.name,
          isCurrent: sibling.slug === slug,
        }))}
      />

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing on file from {country.name} yet.
        </p>
      ) : (
        <>
          <Section
            id="new-releases"
            title="New and coming soon"
            items={fresh}
            mediaType={mediaType}
          />
          <Section
            id="most-popular"
            title="Most popular"
            items={popular}
            mediaType={mediaType}
          />
        </>
      )}
    </section>
  )
}
