import React from 'react'
import Link from 'next/link'
import { Layers } from 'lucide-react'

import { CollectionDetails } from '@/types/collection'
import { MediaType } from '@/types/media'
import { Movie } from '@/types/movie-result'
import { siteConfig } from '@/config/site'
import { byReleaseDate, collectionIntro } from '@/lib/collection-intro'
import { scoreText, toListEntries } from '@/lib/media'
import { collectionDescription } from '@/lib/seo-description'
import {
  breadcrumbJsonLd,
  collectionPageJsonLd,
  itemListJsonLd,
  JsonLd,
} from '@/lib/structured-data'
import { getImageURL, pluralize } from '@/lib/utils'
import { BlurredImage } from '@/components/blurred-image'
import { Card } from '@/components/card'
import { ScoreChip } from '@/components/media/score-chip'

// The whole collection page, minus the data fetch.
//
// Two callers render it: the prerendered app/collection/[id] route (on the
// server, at build) and app/collection-fallback (in the browser, for a
// franchise id the build did not bake). Deliberately free of server-only
// imports so the same file works in both.

/**
 * A film's name, year and score under its poster. The name was only in the
 * poster's alt text and in a hover card a phone never opens, so the page about a
 * franchise did not name its films to anybody reading it (GSC: 25 of 56
 * franchise pages crawled and not indexed, 2026-12-22).
 */
function FilmCaption({ film }: { film: Movie }) {
  const year = film.release_date?.slice(0, 4)
  return (
    // `dir="auto"`: an Arabic title, and the year under it, align to the right.
    <div dir="auto" className="mt-3 space-y-1.5">
      <h2
        title={film.title}
        className="line-clamp-2 text-sm font-medium text-pretty wrap-break-word"
      >
        {film.title}
      </h2>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums empty:hidden">
        {year && <span>{year}</span>}
        {scoreText(film.vote_average) && (
          <ScoreChip voteAverage={film.vote_average} size="sm" />
        )}
      </div>
    </div>
  )
}

export function CollectionView({
  collection,
}: {
  collection: CollectionDetails
}) {
  const parts = React.useMemo(
    () => [...(collection.parts ?? [])].sort(byReleaseDate),
    [collection.parts]
  )
  const intro = React.useMemo(
    () => collectionIntro(collection.name, parts),
    [collection.name, parts]
  )

  return (
    <main className="relative">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', url: '/' },
          { name: 'Movie franchises', url: '/collections' },
          { name: collection.name, url: `/collection/${collection.id}` },
        ])}
      />
      <JsonLd
        data={collectionPageJsonLd({
          name: collection.name,
          description:
            collection.overview || collectionDescription(collection.name),
          url: `${siteConfig.websiteURL}/collection/${collection.id}`,
        })}
      />
      {/* The films in the franchise, in the order the page shows them — a
          collection page that does not say what it collects is a list Google
          has to guess at. */}
      <JsonLd
        data={itemListJsonLd(toListEntries(parts, 'movie'), {
          name: collection.name,
          url: `/collection/${collection.id}`,
        })}
      />

      {/* Backdrop header: fixed pixel heights (NOT dvh/aspect-ratio — those
          collapsed to a sliver and let the title collide with the fixed nav).
          A tall, bottom-aligned band keeps the title clear of the header and
          gives the backdrop room; slight cover-crop is fine for a text banner. */}
      {/* Height is an inline style, not a Tailwind class: this route is new and
          arbitrary/rare height utilities weren't landing in the served CSS
          bundle (scan/SW-cache gap), collapsing the banner to content height.
          Inline style is in the DOM directly, so it can't be dropped. */}
      <section
        className="relative isolate w-full overflow-hidden"
        style={{ height: '28rem' }}
      >
        {collection.backdrop_path && (
          <BlurredImage
            src={getImageURL(collection.backdrop_path)}
            alt={collection.name}
            fill
            // The band is a fixed 448px tall and `object-cover`, so below a
            // ~800px viewport the HEIGHT binds and the backdrop paints ~797 CSS
            // px wide however narrow the screen gets — `100vw` under-described
            // that by 2x on a phone (measured: a 1200px file across 2393 device
            // px). The 640px clause is the same deliberate brake the heroes use;
            // see lib/image-sizes.ts.
            sizes="(max-width: 640px) 160vw, (max-width: 800px) 800px, 100vw"
            className="object-cover object-center"
            intro
            loading="eager"
            fetchPriority="high"
          />
        )}
        <div className="absolute inset-0 bg-linear-to-t from-slate-950 via-slate-950/70 to-slate-950/20" />
        <div className="relative z-10 container flex h-full max-w-(--breakpoint-2xl) flex-col justify-end pb-8 lg:pb-12">
          <span className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.2em] text-cyan-300 uppercase">
            <Layers className="size-3.5" aria-hidden />
            Collection
          </span>
          <h1 className="mt-2 text-2xl font-bold text-white lg:text-4xl">
            {collection.name}
          </h1>
          {collection.overview && (
            <p className="mt-3 max-w-3xl text-sm text-white/70 lg:text-base">
              {collection.overview}
            </p>
          )}
          <p className="mt-3 text-xs font-medium text-white/50">
            {parts.length} {pluralize(parts.length, 'movie')}
          </p>
        </div>
      </section>

      <section className="container max-w-(--breakpoint-2xl) py-10 lg:py-14">
        {/* Below the banner, not in it: the band is a fixed 28rem, and a long
            overview plus this would push the title under the nav. */}
        {intro && (
          <p className="mb-8 max-w-3xl text-sm text-pretty wrap-break-word text-muted-foreground lg:text-base">
            {intro}
          </p>
        )}
        <ol className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 lg:gap-8">
          {parts.map((movie) => (
            <li key={movie.id} className="min-w-0">
              <Card
                item={movie as MediaType}
                itemType="movie"
                isTruncateOverview={false}
              />
              <FilmCaption film={movie} />
            </li>
          ))}
        </ol>
        <Link
          href="/collections"
          className="mt-10 inline-block py-2 text-sm font-medium underline underline-offset-4 transition-colors hover:text-cyan-200"
        >
          All movie franchises
        </Link>
      </section>
    </main>
  )
}
