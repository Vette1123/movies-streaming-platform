// Titles on their way out or just released, by country, for the sitemap ledger.
//
// The sitemap only learned a title from a popular/trending list or from the
// rails of a page that was on one. New Chinese and Thai series are on neither,
// and they are what Bing sends people to: on 2026-12-23, 17 of the 36 usable
// Thai series released in the 90 days around that date were in no sitemap.

const DAY = 24 * 60 * 60 * 1000
const BACK_DAYS = 60
const AHEAD_DAYS = 30
/** TMDB pages read per country and type: the 100 most popular in the window. */
export const PAGES = 5

const isoDay = (time) => new Date(time).toISOString().slice(0, 10)

/** Date-window params for TMDB /discover, which names the date field per type. */
export function releaseWindow(type, now) {
  const field = type === 'tv' ? 'first_air_date' : 'primary_release_date'
  return {
    [`${field}.gte`]: isoDay(now - BACK_DAYS * DAY),
    [`${field}.lte`]: isoDay(now + AHEAD_DAYS * DAY),
  }
}

/**
 * A row with no synopsis or no poster makes an empty page, the kind Google files
 * as "Crawled - currently not indexed". It is picked up on the day TMDB fills it in.
 * `softcore` is TMDB's flag for what `adult` leaves out.
 */
export const isListable = (row) =>
  Boolean(
    row?.id &&
    row.overview?.trim() &&
    row.poster_path &&
    !row.adult &&
    !row.softcore
  )

/**
 * Detail URLs of new releases from every country, in the shape mergeLedger reads.
 * `get(path, params)` resolves to TMDB's JSON or throws. A failed list is skipped
 * and counted: the ledger only ever grows, so the next run picks it up.
 *
 * @returns {Promise<{ urls: string[], failed: number, asked: number }>}
 */
export async function newReleaseUrls({
  countries,
  get,
  origin,
  now,
  concurrency = 6,
}) {
  const jobs = countries.flatMap((country) =>
    [
      ['tv', 'tv-shows'],
      ['movie', 'movies'],
    ].map(([type, section]) => ({ country, type, section }))
  )
  const urls = new Set()
  let failed = 0
  let next = 0

  const readOne = async ({ country, type, section }) => {
    for (let page = 1, total = 1; page <= Math.min(total, PAGES); page++) {
      const data = await get(`discover/${type}`, {
        ...releaseWindow(type, now),
        with_origin_country: country,
        include_adult: 'false',
        language: 'en-US',
        sort_by: 'popularity.desc',
        page,
      })
      total = data.total_pages ?? 1
      for (const row of data.results ?? [])
        if (isListable(row)) urls.add(`${origin}/${section}/${row.id}`)
    }
  }

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++]
        await readOne(job).catch(() => failed++)
      }
    })
  )
  return { urls: [...urls], failed, asked: jobs.length }
}
