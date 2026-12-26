import React from 'react'
import Link from 'next/link'

import { MovieGenre } from '@/types/movie-genre'
import { personSearchHref } from '@/lib/constants'
import { aboutHeading } from '@/lib/seo-title'
import type { TitleProse } from '@/lib/title-prose'
import { cn } from '@/lib/utils'
import { Icons } from '@/components/icons'
import { filledInfoRows } from '@/components/media/extra-info'
import { GenreChips } from '@/components/media/genre-chips'

// One row of the key/value info grid. `value` is a string for movies and can be
// a number for series counts; only non-numeric people fields ever set isLink.
export interface ExtraInfoRow {
  name: string
  value: string | number | undefined
  className?: string
  /** The value is a person's name: link it to a search for them. */
  isLink?: boolean
  /** The value has a page on this site. */
  href?: string
}

interface DetailsExtraInfoLayoutProps {
  title: string
  overview: string
  genres?: MovieGenre[]
  mediaType: 'movie' | 'tv'
  extraInfo: ExtraInfoRow[]
  /** Server-written sentences about the title (lib/title-prose.ts). */
  prose?: TitleProse
}

// Shared body for the movie and series "extra info" detail panels — the two were
// ~95% identical (only field names, the formatter, and the media type differed).
//
// The title, tagline, chips and score row used to open this panel under a plain
// <h1>. They belong to the hero now (components/details-hero.tsx), set in the
// wordmark the homepage uses, so this panel starts at the synopsis under a
// section heading in the same type as "Cast" below it.
export const DetailsExtraInfoLayout = ({
  title,
  overview,
  genres,
  mediaType,
  extraInfo,
  prose,
}: DetailsExtraInfoLayoutProps) => {
  return (
    <section aria-labelledby="details-about">
      <h2
        id="details-about"
        className="mb-3 text-base font-semibold md:text-xl lg:text-2xl"
      >
        {aboutHeading(title)}
      </h2>
      <p className="max-w-[68ch] text-sm leading-relaxed text-foreground/90 sm:text-base lg:text-lg">
        {overview?.trim() || 'No synopsis yet.'}
      </p>
      {prose && prose.paragraphs.length > 0 && (
        <div className="mt-4 max-w-[68ch] space-y-3 text-sm leading-relaxed text-pretty text-muted-foreground sm:text-base">
          {prose.paragraphs.map((paragraph) => (
            // A foreign title can be one word wider than a phone.
            <p key={paragraph} className="wrap-anywhere">
              {paragraph}
            </p>
          ))}
          {prose.related.length > 0 && (
            <p>
              {prose.relatedLead}{' '}
              {prose.related.map((link, index) => (
                <React.Fragment key={link.href}>
                  {index > 0 &&
                    (index === prose.related.length - 1 ? ' or ' : ', ')}
                  <Link
                    href={link.href}
                    className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-cyan-200"
                  >
                    {link.text}
                  </Link>
                </React.Fragment>
              ))}
              .
            </p>
          )}
        </div>
      )}
      <GenreChips genres={genres} mediaType={mediaType} className="mt-5" />
      {/* A definition list: these are labelled facts, and a screen reader
          announces them as pairs. Label column sized to its longest label
          rather than half the panel, so a value sits next to its name instead
          of across a gutter. */}
      <dl className="my-5 grid max-w-xl grid-cols-[auto_1fr] gap-x-8 gap-y-2.5 text-sm sm:text-base">
        {filledInfoRows(extraInfo).map((info) => (
          <React.Fragment key={info.name}>
            <dt className="text-muted-foreground">{info.name}</dt>
            <dd className="font-medium">
              {info.href && (
                <Link
                  href={info.href}
                  className="underline underline-offset-4 transition-colors hover:text-cyan-200"
                >
                  {info.value}
                </Link>
              )}
              {!info.href && info.isLink && (
                <Link
                  href={personSearchHref(String(info.value))}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group inline-flex w-fit items-center gap-1 transition-colors hover:text-cyan-200"
                >
                  <span className="underline underline-offset-4">
                    {info.value}
                  </span>
                  <Icons.arrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" />
                </Link>
              )}
              {!info.href && !info.isLink && (
                <span className={cn('tabular-nums', info.className)}>
                  {info.value}
                </span>
              )}
            </dd>
          </React.Fragment>
        ))}
      </dl>
    </section>
  )
}
