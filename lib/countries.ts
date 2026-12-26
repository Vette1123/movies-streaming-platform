// The countries that have a hub page (/movies/country/<slug>, /tv-shows/country/<slug>).
//
// config/countries.json, not a constant here, because the daily ledger job
// (scripts/sitemap-ledger.mjs) asks TMDB about the same countries and cannot
// import TypeScript. No React and no service imports: lib/seo-facts.ts reads
// this inside the Worker bundle.
//
// Why these: 80 of the 89 titles that brought Bing visitors between 15 Sep and
// 22 Dec 2026 were released since July, most of them Chinese and Thai series too
// small for any popular or trending list, so nothing on the site linked to them.
import countries from '@/config/countries.json'
import { joinNames } from '@/lib/genre-intro'

export interface Country {
  /** ISO 3166-1, what TMDB's with_origin_country takes. */
  code: string
  slug: string
  name: string
  /** "Thai", as in "Thai TV shows". */
  adjective: string
  /** What people type for a drama series from there: "cdrama", never "c-drama". */
  drama?: string
}

export const COUNTRIES: Country[] = countries

export const findCountryBySlug = (slug: string) =>
  COUNTRIES.find((country) => country.slug === slug)

const findCountryByCode = (code?: string) =>
  COUNTRIES.find((country) => country.code === code)

/** "Thai", for the first country a title comes from. Empty when unlisted. */
export const originAdjective = (codes?: string[]) =>
  findCountryByCode(codes?.[0])?.adjective ?? ''

/** schema.org's Country, or undefined for a country the site has no name for. */
export const originCountry = (codes?: string[]) => {
  const name = findCountryByCode(codes?.[0])?.name
  return name ? { '@type': 'Country', name } : undefined
}

const NOT_A_DRAMA = new Set(['Animation', 'Documentary', 'Reality', 'Talk'])

/** " (cdrama)" for a Chinese drama series; empty for every other kind of show. */
export const dramaLabel = (codes?: string[], genres: string[] = []) => {
  const label = findCountryByCode(codes?.[0])?.drama
  if (!label || !genres.includes('Drama')) return ''
  return genres.some((genre) => NOT_A_DRAMA.has(genre)) ? '' : ` (${label})`
}

/** The country hub a title belongs on, or null for a country without one. */
export const countryHub = (type: 'movie' | 'tv', code?: string) => {
  const country = findCountryByCode(code)
  if (!country) return null
  const [base, label] =
    type === 'tv' ? ['/tv-shows', 'TV shows'] : ['/movies', 'movies']
  return {
    name: country.name,
    href: `${base}/country/${country.slug}`,
    text: `${country.adjective} ${label}`,
  }
}

const DAY = 24 * 60 * 60 * 1000
const RECENT_DAYS = 120
const AHEAD_DAYS = 30

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10)

/** The release window the "new" grid covers: the last four months and the next one. */
export const newReleaseWindow = (now: number) => ({
  from: isoDay(now - RECENT_DAYS * DAY),
  to: isoDay(now + AHEAD_DAYS * DAY),
})

const TOP = 5

/**
 * The visible intro: the new titles by name, then the shared line. Without the
 * names 42 pages would differ by one adjective.
 */
export const countryIntro = (
  heading: string,
  newTitles: string[],
  description: string
): string => {
  const top = newTitles.filter(Boolean).slice(0, TOP)
  if (top.length < 2) return description
  return `New ${heading} include ${joinNames(top)}. ${description}`
}
