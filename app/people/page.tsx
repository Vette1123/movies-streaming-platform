import React from 'react'
import { Metadata } from 'next'
import Link from 'next/link'
import { getPeopleWithPages } from '@/services/people'

import { siteConfig } from '@/config/site'
import { SITE_CARD } from '@/lib/og/share-image'
import { withSiteSocial } from '@/lib/page-metadata'
import { groupByInitial, PORTRAITS } from '@/lib/people-index'
import { breadcrumbJsonLd, itemListJsonLd, JsonLd } from '@/lib/structured-data'
import { apiConfig } from '@/lib/tmdbConfig'
import { HUB_TILE_GRID, HubTile } from '@/components/media/hub-tile'
import { PersonPortraitFallback } from '@/components/media/person-portrait-fallback'

export const revalidate = 86400

const TITLE = 'Actors and directors'
const DESCRIPTION =
  'The people behind the films and series on Reely — actors, directors and writers, with every title they have been in, their ratings and where to stream them.'

export const metadata: Metadata = withSiteSocial({
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/people' },
  openGraph: {
    images: SITE_CARD,
    title: `${TITLE} on ${siteConfig.name}`,
    description: DESCRIPTION,
    url: `${siteConfig.websiteURL}/people`,
  },
})

/**
 * The index that keeps the person pages from being orphans.
 *
 * A page reachable only from the sitemap is a page Google treats as
 * unimportant, and person pages are otherwise linked from just the handful of
 * title pages that happen to feature them. One hub linking all of them costs a
 * single route and fixes that.
 */
const PeoplePage = async () => {
  const people = getPeopleWithPages()
  const portraits = people.slice(0, PORTRAITS)
  const more = groupByInitial(people.slice(PORTRAITS))

  return (
    <main className="container py-20 lg:py-32">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', url: '/' },
          { name: 'People', url: '/people' },
        ])}
      />
      <JsonLd
        data={itemListJsonLd(
          portraits.map((person) => ({
            id: person.id,
            name: person.name,
            path: `/person/${person.id}`,
            image: person.profile_path
              ? apiConfig.crawlerImage(person.profile_path)
              : null,
          })),
          { name: TITLE, url: '/people' }
        )}
      />

      <div className="mb-8 space-y-2">
        <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">
          {TITLE}
        </h1>
        <p className="max-w-2xl text-muted-foreground">{DESCRIPTION}</p>
      </div>

      <ul className={HUB_TILE_GRID}>
        {portraits.map((person) => (
          <li key={person.id}>
            <HubTile
              href={`/person/${person.id}`}
              name={person.name}
              image={person.profile_path}
              fallback={<PersonPortraitFallback name={person.name} />}
            >
              <span className="truncate text-sm font-medium">
                {person.name}
              </span>
            </HubTile>
          </li>
        ))}
      </ul>

      {more.length > 0 && (
        <section aria-labelledby="people-a-z" className="mt-16">
          <h2 id="people-a-z" className="text-2xl font-semibold tracking-tight">
            More people, A to Z
          </h2>
          {/* Link classes sit on the list, not on each of ~1,200 anchors: the
              markup is in the document twice (HTML and the RSC payload). */}
          {more.map(({ initial, people: named }) => (
            <section key={initial} aria-label={initial} className="mt-8">
              <h3 className="mb-2 text-lg font-semibold text-muted-foreground">
                {initial}
              </h3>
              <ul className="grid grid-cols-2 gap-x-6 text-sm sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 [&_a]:block [&_a]:py-1.5 [&_a]:wrap-anywhere [&_a]:underline-offset-4 [&_a]:hover:underline pointer-coarse:[&_a]:py-2.5">
                {named.map((person) => (
                  <li key={person.id}>
                    <Link href={`/person/${person.id}`} prefetch={false}>
                      {person.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </section>
      )}
    </main>
  )
}

export default PeoplePage
