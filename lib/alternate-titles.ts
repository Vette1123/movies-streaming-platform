/**
 * The other names a title is searched by.
 *
 * Search Console's queries are full of them ("uuteen elämään 1942", "1998
 * filmek"), and a page that only ever prints one name cannot match the rest:
 * Money Heist is La casa de papel to most of the people looking for it. TMDB
 * answers `alternative_titles` inside the detail request the page already
 * makes (0-3KB), so this costs no request.
 *
 * A film lists up to ~60 of them. Only a handful is printed: the original
 * first, then one per market in the order this site is searched from. A wall
 * of 60 names is keyword stuffing, not information.
 */

interface RawAlternative {
  iso_3166_1?: string
  title?: string
  type?: string
}

/** Films answer `titles`, series answer `results`. */
export interface RawAlternativeTitles {
  titles?: RawAlternative[]
  results?: RawAlternative[]
}

const LIMIT = 6

/**
 * GB, CA and IN are left to the tail on purpose: TMDB files Welsh under GB
 * ("Dechreuad y Creu" for Inception), French under CA and one of fifteen
 * languages under IN. JP and KR carry the romanised name of their own films.
 */
const MARKETS = 'MX BR ES US FR DE IT JP KR TR PL ID RU'.split(' ')

/** Never on a poster: a working title, or an editor's literal translation. */
const NOT_A_NAME = /working|translat/i

/** "BB" is a fan's shorthand. A short name in another script is a real one. */
const ABBREVIATION = /^[A-Z0-9]{1,3}$/

/**
 * How the names are joined in a sentence or a fact. Half of them hold commas
 * ("Il buono, il brutto, il cattivo"), and a comma list of those is unreadable.
 */
export const titleSeparator = (names: string[]) =>
  names.some((name) => name.includes(',')) ? '; ' : ', '

const clean = (value?: string | null) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()

/** Case, accents and punctuation do not make a second name. */
const keyOf = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[\p{P}\p{Z}]/gu, '')
    .toLowerCase()

const marketRank = (country?: string) => {
  const index = MARKETS.indexOf(country ?? '')
  return index === -1 ? MARKETS.length : index
}

export function alternateTitles(
  title: string,
  original?: string | null,
  raw?: RawAlternativeTitles
): string[] {
  const seen = new Set([keyOf(title)])
  const out: string[] = []
  const add = (value: string) => {
    const key = keyOf(value)
    if (!key || seen.has(key) || out.length >= LIMIT) return false
    seen.add(key)
    out.push(value)
    return true
  }

  add(clean(original))

  const markets = new Set<string>()
  const ranked = (raw?.titles ?? raw?.results ?? [])
    .filter((item) => !NOT_A_NAME.test(item.type ?? ''))
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        marketRank(a.item.iso_3166_1) - marketRank(b.item.iso_3166_1) ||
        a.index - b.index
    )
  for (const { item } of ranked) {
    const market = item.iso_3166_1 ?? ''
    const name = clean(item.title)
    if (markets.has(market) || ABBREVIATION.test(name)) continue
    if (add(name)) markets.add(market)
  }
  return out
}
