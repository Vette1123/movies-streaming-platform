import { DAY_MS, localDayNumber } from '@/lib/local-day'
import { dateFormatter } from '@/lib/utils'

export interface AiringLabel {
  label: string
  /** Today / tomorrow — the chip is worth more attention. */
  urgent: boolean
}

/** An episode that is not out, by its own date or by an earlier one's. */
export interface UnairedTarget extends AiringLabel {
  /** `label` is about this episode, which has to air first. */
  behind?: string
}

// Calendar days to the air date on the visitor's own wall, null with no date.
const daysUntil = (
  airDate: string | null | undefined,
  now: number,
  offsetMinutes: number
) => {
  if (!airDate) return null
  const stamp = Date.parse(`${airDate.slice(0, 10)}T00:00:00Z`)
  if (!Number.isFinite(stamp)) return null
  return stamp / DAY_MS - localDayNumber(now, offsetMinutes)
}

/**
 * Label for an upcoming air date, or null when there is nothing worth a chip.
 *
 * Calendar days apart rather than a duration, and on the visitor's OWN
 * calendar: "today" is the day on their wall. Counting UTC days made a US
 * prime-time episode lose its chip at 8pm EDT, an hour before it aired, and
 * called tomorrow's episode "today" all evening. The chip is mount-gated, so
 * the server never has to agree with a zone it cannot know. The far-date
 * string still goes through the pinned `dateFormatter`.
 *
 * Past dates, empty strings and unparseable values all return null: a series
 * that has ended, or a bad payload, must not grow a chip that says "Airs
 * today" about something that already aired.
 */
export function airingLabel(
  airDate: string | null | undefined,
  now: number = Date.now(),
  offsetMinutes: number = new Date(now).getTimezoneOffset()
): AiringLabel | null {
  const days = daysUntil(airDate, now, offsetMinutes)
  if (days === null || days < 0) return null
  if (days === 0) return { label: 'Airs today', urgent: true }
  if (days === 1) return { label: 'Airs tomorrow', urgent: true }
  if (days <= 7) return { label: `Airs in ${days} days`, urgent: false }
  return {
    label: `Airs ${dateFormatter(airDate as string, true)}`,
    urgent: false,
  }
}

/**
 * The chip for an episode that cannot be played yet, or null when it can.
 *
 * Today counts as playable: TMDB's date is the US premiere with no hour, so it
 * may already be out. No date counts too, because old specials have none. The
 * date is short because this sits on a 144px thumb.
 */
export function unairedEpisode(
  airDate: string | null | undefined,
  now: number = Date.now(),
  offsetMinutes: number = new Date(now).getTimezoneOffset()
): AiringLabel | null {
  const days = daysUntil(airDate, now, offsetMinutes)
  if (days === null || days < 1) return null
  if (days <= 7) return airingLabel(airDate, now, offsetMinutes)

  const day = new Date(`${(airDate as string).slice(0, 10)}T00:00:00Z`)
  const date = day.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year:
      day.getUTCFullYear() === new Date(now).getUTCFullYear()
        ? undefined
        : 'numeric',
    timeZone: 'UTC',
  })
  return { label: `Airs ${date}`, urgent: false }
}

interface DatedEpisode {
  episode_number: number
  season_number?: number | null
  air_date?: string | null
}

/**
 * The episodes of one season that cannot be played yet, by number.
 *
 * TMDB dates a season a few weeks ahead and lists the rest with no date. One of
 * those after an episode still to come is not out either, and it looked ready:
 * a tap opened an empty player and ticked everything before it. Not when a later
 * one is already out: then the date still to come is the odd one. Specials keep
 * the plain rule, because season 0 is not in airing order.
 */
export function unairedEpisodes(
  episodes: readonly DatedEpisode[],
  now: number = Date.now(),
  offsetMinutes: number = new Date(now).getTimezoneOffset()
): Map<number, AiringLabel> {
  const unaired = new Map<number, AiringLabel>()
  const dated = episodes.map((episode) =>
    unairedEpisode(episode.air_date, now, offsetMinutes)
  )
  const newestOut = episodes.reduce(
    (newest, { air_date }, index) =>
      air_date && !dated[index] ? index : newest,
    -1
  )
  let afterUnaired = false
  episodes.forEach((episode, index) => {
    const undated = afterUnaired && !episode.air_date && episode.season_number
    const label = undated
      ? { label: 'No date yet', urgent: false }
      : dated[index]
    if (label) unaired.set(episode.episode_number, label)
    if (dated[index] && index > newestOut) afterUnaired = true
  })
  return unaired
}

/** The numbers the chip needs off TMDB's `next_episode_to_air`. */
export interface NextEpisode {
  air_date?: string | null
  season_number?: number | null
  episode_number?: number | null
}

/**
 * "S2 E5", or null when the numbers are missing or are not a regular episode.
 * Season 0 is TMDB's "Specials" bucket, where "S0 E3" names nothing a viewer
 * would recognise, so it gets the plain label.
 */
export function episodeCode(episode: NextEpisode | null | undefined) {
  const season = episode?.season_number
  const number = episode?.episode_number
  if (!Number.isInteger(season) || !Number.isInteger(number)) return null
  if ((season as number) < 1 || (number as number) < 1) return null
  return `S${season} E${number}`
}

/** "Airs tomorrow" + "S2 E5" → "S2 E5 airs tomorrow"; no code, no change. */
export function withEpisode(label: string, code: string | null): string {
  if (!code) return label
  return `${code} ${label.charAt(0).toLowerCase()}${label.slice(1)}`
}

// TMDB's terminal series statuses. An ended show can keep a stale future date
// in `next_episode_to_air`, and a chip announcing it would be a false promise.
const ENDED_STATUSES = new Set(['Ended', 'Canceled'])

/**
 * When the episode a play button is about to start airs, or null when it can
 * be played. The season's own list answers when the page holds it: TMDB's
 * "next episode" names today's until the day is over, and somebody who has just
 * watched that one wants to know about the one behind it. Without the list, the
 * next episode to air and everything after it are still to come.
 *
 * Progress counts a season's episodes whether or not they are out, so somebody
 * caught up with a running show was offered next week's episode, pressed play
 * and got an empty player (9 people in 60 days, PostHog, 2027-01-02).
 */
export function unairedTarget(
  series: Parameters<typeof upcomingEpisode>[0],
  target: { season: number; episode: number },
  episodes: readonly DatedEpisode[] = [],
  now: number = Date.now(),
  offsetMinutes: number = new Date(now).getTimezoneOffset()
): UnairedTarget | null {
  const listed = episodes.some(
    (episode) =>
      episode.season_number === target.season &&
      episode.episode_number === target.episode
  )
  if (listed)
    return (
      unairedEpisodes(episodes, now, offsetMinutes).get(target.episode) ?? null
    )
  const next = upcomingEpisode(series)
  const code = episodeCode(next)
  const airs = unairedEpisode(next?.air_date, now, offsetMinutes)
  if (!next || !code || !airs) return null
  const ahead =
    target.season - (next.season_number as number) ||
    target.episode - (next.episode_number as number)
  if (ahead < 0) return null
  return ahead === 0 ? airs : { ...airs, behind: code }
}

/** The episode an airing chip should announce, or null when there is none. */
export function upcomingEpisode(series?: {
  status?: string
  next_episode_to_air?: NextEpisode | null
}): NextEpisode | null {
  if (!series || ENDED_STATUSES.has(series.status ?? '')) return null
  return series.next_episode_to_air ?? null
}
