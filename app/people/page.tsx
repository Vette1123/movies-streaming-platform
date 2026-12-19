import React from 'react'
import { Metadata } from 'next'
import Link from 'next/link'
import { getPeopleWithPages } from '@/services/people'

import { siteConfig } from '@/config/site'
import {
  HUB_PORTRAIT_SIZES,
  hubPortraitSrc,
  POSTER_QUALITY,
} from '@/lib/image-loader'
import { SITE_CARD } from '@/lib/og/share-image'
import { withSiteSocial } from '@/lib/page-metadata'
import { breadcrumbJsonLd, itemListJsonLd, JsonLd } from '@/lib/structured-data'
import { getPosterImageURL } from '@/lib/utils'
import { BlurredImage } from '@/components/blurred-image'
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
          people.map((person) => ({
            id: person.id,
            name: person.name,
            path: `/person/${person.id}`,
            image: person.profile_path
              ? getPosterImageURL(person.profile_path)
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

      <ul className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
        {people.map((person) => (
          <li key={person.id}>
            <Link
              href={`/person/${person.id}`}
              className="group flex flex-col gap-2"
            >
              <div className="relative aspect-2/3 w-full overflow-hidden rounded-lg shadow-md">
                {person.profile_path ? (
                  <BlurredImage
                    src={hubPortraitSrc(
                      getPosterImageURL(person.profile_path),
                      POSTER_QUALITY
                    )}
                    alt={person.name}
                    fill
                    // A `fill` image normally gets all 13 of Next's widths, and
                    // over ~800 tiles that srcset alone was 1.5 MB of the 2.9 MB
                    // page. `hubPortrait` replaces it with a two-entry srcset
                    // (160w/320w) for the ~150px tile; `unoptimized` keeps Next's
                    // srcset out so the two don't both ship.
                    hubPortrait
                    sizes={HUB_PORTRAIT_SIZES}
                    unoptimized
                    quality={POSTER_QUALITY}
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  // No headshot: an empty src here requested a broken image.
                  <PersonPortraitFallback name={person.name} />
                )}
              </div>
              <span className="truncate text-sm font-medium">
                {person.name}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}

export default PeoplePage
