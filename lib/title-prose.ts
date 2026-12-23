/**
 * The prose under "About <title>" on a movie or TV page.
 *
 * Search impressions fell ~85% after the November core update and 33 sampled
 * title URLs were "Crawled - currently not indexed": a title page was a TMDB
 * mirror, synopsis plus a fact grid. This turns data the page ALREADY holds
 * (details, credits, similar/recommended) into a few plain sentences that no
 * other site prints. No new request, no new file per route. Templates vary by
 * id so neighbouring pages do not read alike; every field is optional and a
 * missing one drops its clause, never leaves a hole.
 *
 * Where-to-watch is deliberately absent: `watch/providers` left the detail
 * fetch on purpose (lib/tmdb-append.ts) and Reely plays the title itself.
 */

import type { Credit } from '@/types/credit'
import type { MovieDetails } from '@/types/movie-details'
import type { Movie } from '@/types/movie-result'
import type { SeriesDetails } from '@/types/series-details'
import { episodeCode, upcomingEpisode } from '@/lib/airing'
import { titleSeparator } from '@/lib/alternate-titles'
import { longDate } from '@/lib/seo-facts'

export type TitleKind = 'movie' | 'tv'

export interface ProseCast {
  name: string
  character?: string
}

export interface ProseRelated {
  id: number
  title: string
}

export interface TitleProseInput {
  kind: TitleKind
  id: number
  title: string
  /** ISO date: release_date, or first_air_date for TV. */
  date?: string
  /** TV only: last_air_date. */
  endDate?: string
  genres?: string[]
  /** Minutes. */
  runtime?: number
  /** Director for a film; creators for a series. */
  makers?: string[]
  cast?: ProseCast[]
  voteAverage?: number
  voteCount?: number
  status?: string
  collection?: string
  seasons?: number
  episodes?: number
  /** TV only: the dated episode still to come, "S1 E9" and its ISO date. */
  nextEpisode?: { code: string; date: string } | null
  related?: ProseRelated[]
  /** Other names it is searched by, original first. */
  aka?: string[]
}

export interface TitleProse {
  paragraphs: string[]
  /** "If you liked it" lead-in, shown before the links. Empty with no links. */
  relatedLead: string
  related: { href: string; text: string }[]
}

/** Below this a TMDB average is a handful of people, not a reception. */
export const MIN_VOTES = 50
const MAX_GENRES = 3
const MAX_CAST = 3
const MAX_AKA = 4
const MAX_RELATED = 3

function pick<T>(options: T[], id: number): T {
  return options[Math.abs(id) % options.length]
}

export function joinList(items: string[]): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

function article(word: string): string {
  return /^[aeiou]/i.test(word) ? 'an' : 'a'
}

function yearOf(date?: string): string {
  const match = /^\d{4}/.exec(date ?? '')
  return match ? match[0] : ''
}

export function formatRuntime(minutes?: number): string {
  if (!minutes || minutes < 1) return ''
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  if (h === 0) return plural(m, 'minute', 'minutes')
  if (m === 0) return plural(h, 'hour', 'hours')
  return `${plural(h, 'hour', 'hours')} ${plural(m, 'minute', 'minutes')}`
}

function genreList(genres?: string[]): string[] {
  return (genres ?? [])
    .map((g) => g.trim())
    .filter(Boolean)
    .slice(0, MAX_GENRES)
    .map((g) => g.toLowerCase())
}

function cleanNames(names?: string[]): string[] {
  return (names ?? []).map((n) => n.trim()).filter(Boolean)
}

/** "a 2019 crime and drama film", "a crime and drama series" — gaps drop out. */
function descriptor(
  kind: TitleKind,
  year: string,
  genres: string[],
  yearFirst: boolean
): string {
  const noun = kind === 'movie' ? 'film' : 'TV series'
  const genre = joinList(genres)
  const lead = [yearFirst ? year : '', genre].filter(Boolean).join(' ')
  const phrase = [lead, noun].filter(Boolean).join(' ')
  return `${article(phrase)} ${phrase}`
}

function movieIdentity(i: TitleProseInput): string {
  const year = yearOf(i.date)
  const genres = genreList(i.genres)
  const makers = joinList(cleanNames(i.makers).slice(0, 2))
  const runtime = formatRuntime(i.runtime)
  const by = makers ? ` directed by ${makers}` : ''
  const length = runtime ? ` It runs ${runtime}.` : ''
  const variant = pick([0, 1, 2], i.id)
  if (variant === 1 && year) {
    return `Released in ${year}, ${i.title} is ${descriptor('movie', '', genres, false)}${by}.${length}`
  }
  if (variant === 2) {
    return `${i.title} is ${descriptor('movie', year, genres, true)}${by}.${length}`
  }
  const when = year ? ` from ${year}` : ''
  return `${i.title} is ${descriptor('movie', '', genres, false)}${when}${by}.${length}`
}

function tvSpan(i: TitleProseInput): string {
  const start = yearOf(i.date)
  const end = yearOf(i.endDate)
  const ended = /ended|cancel/i.test(i.status ?? '')
  if (start && end && end !== start && ended)
    return `, which aired from ${start} to ${end}`
  if (start && ended) return `, which aired in ${start}`
  if (start) return `, which has aired since ${start}`
  return ''
}

function tvSize(i: TitleProseInput): string {
  const s =
    i.seasons && i.seasons > 0 ? plural(i.seasons, 'season', 'seasons') : ''
  const e =
    i.episodes && i.episodes > 0
      ? plural(i.episodes, 'episode', 'episodes')
      : ''
  return [s, e].filter(Boolean).join(' and ')
}

function tvIdentity(i: TitleProseInput): string {
  const year = yearOf(i.date)
  const genres = genreList(i.genres)
  const makers = joinList(cleanNames(i.makers).slice(0, 2))
  const by = makers ? ` created by ${makers}` : ''
  const size = tvSize(i)
  const ended = /ended|cancel/i.test(i.status ?? '')
  const sizeSentence = size ? ` It has ${size} so far.` : ''
  const sizeDone = size ? ` It ran for ${size}.` : ''
  const tail = ended ? sizeDone : sizeSentence
  if (pick([0, 1], i.id) === 1 && year) {
    const end = yearOf(i.endDate)
    const finale = ended && end && end !== year ? ` and ended in ${end}` : ''
    return `First aired in ${year}${finale}, ${i.title} is ${descriptor('tv', '', genres, false)}${by}.${tail}`
  }
  return `${i.title} is ${descriptor('tv', '', genres, false)}${by}${tvSpan(i)}.${tail}`
}

function castSentence(i: TitleProseInput): string {
  const cast = (i.cast ?? []).filter((c) => c.name?.trim()).slice(0, MAX_CAST)
  if (cast.length === 0) return ''
  const withRole = cast.filter((c) => c.character?.trim())
  const verb = pick(['stars', 'features', 'is led by'], i.id)
  const names = joinList(cast.map((c) => c.name.trim()))
  if (withRole.length < 2) return `${i.title} ${verb} ${names}.`
  const [first, ...rest] = cast
  const roleOf = (c: ProseCast) =>
    c.character?.trim()
      ? `${c.name.trim()} as ${c.character.trim()}`
      : c.name.trim()
  const lead = first.character?.trim()
    ? pick(
        [
          roleOf(first),
          `${first.name.trim()} in the role of ${first.character.trim()}`,
        ],
        i.id
      )
    : roleOf(first)
  const tail = rest.map(roleOf)
  return tail.length > 0
    ? `The cast is headed by ${lead}, with ${joinList(tail)}.`
    : `The cast is headed by ${lead}.`
}

const BANDS: { min: number; phrase: string }[] = [
  { min: 8, phrase: 'very highly rated' },
  { min: 7, phrase: 'well received' },
  { min: 6, phrase: 'liked, if not loved' },
  { min: 5, phrase: 'a divisive watch' },
  { min: 0, phrase: 'poorly received' },
]

function bandOf(average: number): string {
  return (BANDS.find((b) => average >= b.min) ?? BANDS[BANDS.length - 1]).phrase
}

function receptionSentence(i: TitleProseInput): string {
  const votes = i.voteCount ?? 0
  const avg = i.voteAverage ?? 0
  if (votes < MIN_VOTES || avg <= 0) return ''
  const score = avg.toFixed(1)
  const count = votes.toLocaleString('en-US')
  const band = bandOf(avg)
  const variant = pick([0, 1], i.id)
  if (variant === 1) {
    return `Viewers have scored it ${score} out of 10 on TMDB across ${count} votes, which makes it ${band}.`
  }
  return `It scores ${score} out of 10 on TMDB from ${count} votes, which counts as ${band}.`
}

/** Names the next episode when TMDB has dated it; that is what people look up. */
function returningSentence(i: TitleProseInput): string {
  const date = longDate(i.nextEpisode?.date)
  if (!i.nextEpisode || !date)
    return 'The series is still returning, so more episodes may follow.'
  return `The next episode, ${i.nextEpisode.code}, is due on ${date}.`
}

function standingSentence(i: TitleProseInput): string {
  const parts: string[] = []
  const collection = i.collection?.trim()
  if (i.kind === 'movie' && collection) {
    parts.push(
      `It belongs to the ${collection}, which Reely lists film by film.`
    )
  }
  const status = (i.status ?? '').trim()
  if (i.kind === 'movie' && status && status !== 'Released') {
    parts.push(`Its status on TMDB is ${status.toLowerCase()}.`)
  }
  if (i.kind === 'tv' && /returning/i.test(status)) {
    parts.push(returningSentence(i))
  }
  if (i.kind === 'tv' && /cancel/i.test(status)) {
    parts.push('The series was cancelled and has no new episodes coming.')
  }
  return parts.join(' ')
}

function relatedLinks(i: TitleProseInput): TitleProse['related'] {
  const base = i.kind === 'movie' ? '/movies' : '/tv-shows'
  const seen = new Set<number>([i.id])
  const out: TitleProse['related'] = []
  for (const r of i.related ?? []) {
    if (out.length >= MAX_RELATED) break
    const text = r.title?.trim()
    if (!text || !r.id || seen.has(r.id)) continue
    seen.add(r.id)
    out.push({ href: `${base}/${r.id}`, text })
  }
  return out
}

/** The names people search a title by, in the page's own words. */
function akaSentence(i: TitleProseInput): string {
  const names = cleanNames(i.aka).slice(0, MAX_AKA)
  if (names.length === 0) return ''
  const separator = titleSeparator(names)
  const list = separator === ', ' ? joinList(names) : names.join(separator)
  return `It is also known as ${list}.`
}

export function buildTitleProse(input: TitleProseInput): TitleProse {
  const identity =
    input.kind === 'movie' ? movieIdentity(input) : tvIdentity(input)
  const paragraphs = [
    [identity, akaSentence(input)].filter(Boolean).join(' '),
    castSentence(input),
    [receptionSentence(input), standingSentence(input)]
      .filter(Boolean)
      .join(' '),
  ].filter((p) => p.trim().length > 0)
  const related = relatedLinks(input)
  const lead = pick(
    [`If you liked ${input.title}, try`, `After ${input.title}, try`],
    input.id
  )
  return { paragraphs, relatedLead: related.length > 0 ? lead : '', related }
}

function billedCast(credits?: Credit): ProseCast[] {
  return (credits?.cast ?? [])
    .slice()
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, MAX_CAST)
    .map((c) => ({ name: c.name, character: c.character }))
}

/** Recommended first (closer taste match), then similar; ids dedupe later. */
function relatedTitles(...lists: Movie[][]): ProseRelated[] {
  return lists.flat().map((m) => ({ id: m.id, title: m.title ?? m.name ?? '' }))
}

export function movieProse(
  movie: MovieDetails,
  credits: Credit | undefined,
  recommended: Movie[],
  similar: Movie[]
): TitleProse {
  return buildTitleProse({
    kind: 'movie',
    id: movie.id,
    title: movie.title,
    aka: movie.aka,
    date: movie.release_date,
    genres: movie.genres?.map((g) => g.name),
    runtime: movie.runtime,
    makers: (credits?.crew ?? [])
      .filter((c) => c.job === 'Director')
      .map((c) => c.name),
    cast: billedCast(credits),
    voteAverage: movie.vote_average,
    voteCount: movie.vote_count,
    status: movie.status,
    collection: movie.belongs_to_collection?.name,
    related: relatedTitles(recommended ?? [], similar ?? []),
  })
}

function datedEpisode(series: SeriesDetails): TitleProseInput['nextEpisode'] {
  const next = upcomingEpisode(series)
  const code = episodeCode(next)
  return code && next?.air_date ? { code, date: next.air_date } : null
}

export function seriesProse(
  series: SeriesDetails,
  credits: Credit | undefined,
  recommended: Movie[],
  similar: Movie[]
): TitleProse {
  return buildTitleProse({
    kind: 'tv',
    id: series.id,
    title: series.name,
    aka: series.aka,
    date: series.first_air_date,
    endDate: series.last_air_date,
    genres: series.genres?.map((g) => g.name),
    makers: series.created_by?.map((c) => c.name),
    cast: billedCast(credits),
    voteAverage: series.vote_average,
    voteCount: series.vote_count,
    status: series.status,
    seasons: series.number_of_seasons,
    episodes: series.number_of_episodes,
    nextEpisode: datedEpisode(series),
    related: relatedTitles(recommended ?? [], similar ?? []),
  })
}
