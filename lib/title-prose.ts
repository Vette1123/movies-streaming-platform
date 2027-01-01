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
import { dramaLabel, originAdjective } from '@/lib/countries'
import { episodesAnswer, isUpcoming, longDate } from '@/lib/seo-facts'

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
  /** ISO 3166-1 codes, the first being where it comes from. */
  countries?: string[]
  /** TV only: the channel or service it premiered on. */
  network?: string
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
  /** ISO day the sentences are written on. Only a test passes one. */
  today?: string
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

export function formatRuntime(minutes?: number): string {
  if (!minutes || minutes < 1) return ''
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  if (h === 0) return plural(m, 'minute', 'minutes')
  if (m === 0) return plural(h, 'hour', 'hours')
  return `${plural(h, 'hour', 'hours')} ${plural(m, 'minute', 'minutes')}`
}

// TMDB's joined names, as words that survive a list: "action & adventure and
// sci-fi & fantasy" cannot be read.
const GENRE_WORDS: Record<string, string> = {
  animation: 'animated',
  'action & adventure': 'action-adventure',
  'sci-fi & fantasy': 'sci-fi fantasy',
  'war & politics': 'war-and-politics',
}

function genreList(genres?: string[]): string[] {
  return (genres ?? [])
    .map((g) => g.trim())
    .filter(Boolean)
    .slice(0, MAX_GENRES)
    .map((g) => g.toLowerCase())
    .map((g) => GENRE_WORDS[g] ?? g)
}

function cleanNames(names?: string[]): string[] {
  return (names ?? []).map((n) => n.trim()).filter(Boolean)
}

/** "a Thai crime and drama film", "a Chinese drama TV series (cdrama)". */
function descriptor(i: TitleProseInput): string {
  const noun = i.kind === 'movie' ? 'film' : 'TV series'
  const phrase = [
    originAdjective(i.countries),
    joinList(genreList(i.genres)),
    noun,
  ]
    .filter(Boolean)
    .join(' ')
  const drama = i.kind === 'tv' ? dramaLabel(i.countries, i.genres) : ''
  return `${article(phrase)} ${phrase}${drama}`
}

function byline(verb: string, makers?: string[]): string {
  const names = joinList(cleanNames(makers).slice(0, 2))
  return names ? ` ${verb} by ${names}` : ''
}

function movieIdentity(i: TitleProseInput): string {
  const date = longDate(i.date)
  const what = `${descriptor(i)}${byline('directed', i.makers)}`
  const runtime = formatRuntime(i.runtime)
  const length = runtime ? ` It runs ${runtime}.` : ''
  if (!date) return `${i.title} is ${what}.${length}`
  if (isUpcoming(i.date, i.today))
    return `${i.title} is ${what}. Its release date is ${date}.${length}`
  return pick(
    [
      `${i.title} is ${what}, released on ${date}.${length}`,
      `Released on ${date}, ${i.title} is ${what}.${length}`,
      `${i.title} came out on ${date}. It is ${what}.${length}`,
    ],
    i.id
  )
}

function tvIdentity(i: TitleProseInput): string {
  const date = longDate(i.date)
  const what = `${descriptor(i)}${byline('created', i.makers)}`
  const network = i.network?.trim()
  const when = `${date}${network ? ` on ${network}` : ''}`
  if (!date) return `${i.title} is ${what}.`
  if (isUpcoming(i.date, i.today))
    return `${i.title} is ${what}. Its release date is ${when}.`
  return pick(
    [
      `${i.title} is ${what}. It premiered on ${when}.`,
      `First aired on ${when}, ${i.title} is ${what}.`,
    ],
    i.id
  )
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
  return `The next episode is ${i.nextEpisode.code}, and its release date is ${date}.`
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
  const started = !isUpcoming(i.date, i.today)
  if (i.kind === 'tv' && started && /returning/i.test(status)) {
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

/** A series answers the episode question first, then says how it was received. */
function closing(i: TitleProseInput): string[] {
  const join = (...parts: string[]) => parts.filter(Boolean).join(' ')
  if (i.kind === 'movie')
    return [join(receptionSentence(i), standingSentence(i))]
  const answer = episodesAnswer({
    ...i,
    firstAired: i.date,
    lastAired: i.endDate,
  })
  // The answer already says when a cancelled series stopped.
  const cancelled = answer && /cancel/i.test(i.status ?? '')
  const standing = cancelled ? '' : standingSentence(i)
  return [join(answer, standing), receptionSentence(i)]
}

export function buildTitleProse(input: TitleProseInput): TitleProse {
  const identity =
    input.kind === 'movie' ? movieIdentity(input) : tvIdentity(input)
  const paragraphs = [
    [identity, akaSentence(input)].filter(Boolean).join(' '),
    castSentence(input),
    ...closing(input),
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
    countries: movie.origin_country,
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
    countries: series.origin_country,
    // TMDB does not say which of several it premiered on.
    network:
      series.networks?.length === 1 ? series.networks[0].name : undefined,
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
