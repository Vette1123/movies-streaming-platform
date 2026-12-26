import { originCountry } from '@/lib/countries'
import { isImdbId } from '@/lib/imdb-id'

// No aggregateRating on titles, on purpose (removed 2026-11-17). The only
// votes this site has are TMDB's, and Google's review-snippet policy forbids
// marking up ratings aggregated from another site: on ~48,000 title pages that
// is a structured-data manual action waiting to happen. The scores stay
// visible on the page; they just are not claimed as this site's own.
// tests/json-ld-escape.test.ts fails if the property comes back.

/**
 * JSON for inside a <script type="application/ld+json">. Escapes `<` so a
 * value (a user's list name, a TMDB overview) can never close the script, and
 * U+2028/U+2029 for older parsers. JSON.parse reads the escapes back as-is.
 */
export const jsonLdText = (data: unknown): string =>
  JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

/**
 * People, as schema.org wants them.
 *
 * Names only, with no `@id` and no URL: a cast list is the one place where a
 * wrong identifier is worse than a missing one, and TMDB person ids are not
 * stable enough across merges to publish as identity claims. The names are what
 * make the entity graph connect "who is in this" to the title.
 */
export const personList = (names?: (string | null | undefined)[] | null) => {
  const clean = (names ?? []).filter((name): name is string => Boolean(name))
  if (!clean.length) return undefined
  return clean.map((name) => ({ '@type': 'Person', name }))
}

/**
 * TMDB's language code as schema.org takes it. Two of TMDB's are its own: "cn"
 * is Cantonese ("yue") and "xx" means no language, which is no claim at all.
 */
export const schemaLanguage = (code?: string | null): string | undefined => {
  if (code === 'xx') return undefined
  return code === 'cn' ? 'yue' : code || 'en'
}

/**
 * A series ends when TMDB says so. `last_air_date` alone is the latest episode
 * of a running one, and publishing that as endDate says the show is over.
 */
export const seriesEndDate = (
  status?: string | null,
  lastAired?: string | null
): string | undefined =>
  lastAired && /ended|cancel/i.test(status ?? '') ? lastAired : undefined

/**
 * The Worker's tail-id Movie / TVSeries node. It has to name the same entity,
 * with the same properties, as movieJsonLd / tvSeriesJsonLd in
 * lib/structured-data.tsx do for prerendered ids: it drifted once (a TVSeries
 * with `datePublished` instead of `startDate`, no `@id`, no `inLanguage`) on
 * ~13,900 URLs. tests/tail-json-ld.test.ts holds the two together. It lives
 * here, not there, because that module is React and the Worker stays lean.
 */
export function tailTitleJsonLd(input: {
  type: 'movie' | 'tv'
  id: number | string
  name: string
  alternateNames?: string[]
  canonical: string
  description: string
  image?: string | null
  genres?: string[]
  /** YYYY-MM-DD: release date for a movie, first air date for a series. */
  released?: string
  /** ISO 3166-1 codes, the first being where it comes from. */
  countries?: string[]
  /** Series only: how it stands and its counts, as the baked page has them. */
  status?: string | null
  lastAired?: string | null
  seasons?: number | null
  episodes?: number | null
  duration?: string
  originalLanguage?: string | null
  imdbId?: string | null
  cast?: string[]
  directors?: string[]
  creators?: string[]
}): Record<string, unknown> {
  const tv = input.type === 'tv'
  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': tv ? 'TVSeries' : 'Movie',
    '@id': `${input.canonical}#${tv ? 'tv-series' : 'movie'}`,
    url: input.canonical,
    name: input.name,
    inLanguage: schemaLanguage(input.originalLanguage),
    countryOfOrigin: originCountry(input.countries),
    description: input.description,
    sameAs: titleSameAs(input.type, input.id, input.imdbId),
  }
  if (input.alternateNames?.length) schema.alternateName = input.alternateNames
  if (input.image) schema.image = input.image
  if (input.genres?.length) schema.genre = input.genres
  if (input.released) {
    if (tv) schema.startDate = input.released
    else {
      schema.datePublished = input.released
      schema.dateCreated = input.released
    }
  }
  const ended = seriesEndDate(input.status, input.lastAired)
  if (tv && ended) schema.endDate = ended
  if (tv && input.seasons) schema.numberOfSeasons = input.seasons
  if (tv && input.episodes) schema.numberOfEpisodes = input.episodes
  if (input.duration) schema.duration = input.duration
  const actors = personList(input.cast)
  if (actors) schema.actor = actors
  const directors = personList(input.directors)
  if (directors) schema.director = directors
  const creators = personList(input.creators)
  if (creators) schema.creator = creators
  return schema
}

/**
 * The same title on the databases search engines already trust.
 *
 * Unlike a person's id (see personList), a title's TMDB id is the id this page
 * is built from, so the claim is true by construction; IMDb only when the
 * payload already carries it, never a guessed or looked-up one. Shared with
 * the Worker's tail-id fallback, so both say the same.
 */
export const titleSameAs = (
  kind: 'movie' | 'tv',
  id: number | string,
  imdbId?: string | null
): string[] => {
  const links = [`https://www.themoviedb.org/${kind}/${id}`]
  if (isImdbId(imdbId)) {
    links.push(`https://www.imdb.com/title/${imdbId}/`)
  }
  return links
}
