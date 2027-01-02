// pnpm sitemap:ledger — fold the live sitemap's title URLs into
// data/sitemap-ledger.json, which lib/sitemap-sections.ts keeps advertising forever.
// See scripts/lib/sitemap-ledger.mjs for why.
//
// Runs before every deploy build (so a URL listed for one six-hour window is
// carried into the next sitemap) and in the daily Ratings job, which commits
// the file so the floor survives a deploy that could not read the live site.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

import { demandIds, listableIds } from './lib/demand.mjs'
import { liveSitemapUrls } from './lib/indexnow.mjs'
import { newReleaseUrls } from './lib/new-releases.mjs'
import {
  googleAccessToken,
  readBingPages,
  readGscRows,
} from './lib/search-engines.mjs'
import {
  detailIds,
  dropDeleted,
  mergeLedger,
  readExport,
} from './lib/sitemap-ledger.mjs'
import { BING_SITE, GSC_SITE } from './lib/submit-sitemaps.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const FILE = path.join(ROOT, 'data', 'sitemap-ledger.json')
const COUNTRIES_FILE = path.join(ROOT, 'config', 'countries.json')
// No size check here: the ledger is served in fixed-size shards
// (LEDGER_SHARDS in lib/sitemap-sections.ts), so it can grow without any one
// sitemap file nearing the 50,000-URL limit. Until 2026-11-23 this exited 1 at
// 80% of one file, which stopped the daily Ratings job and the ledger with it.

const urls = await liveSitemapUrls()
if (urls === null) {
  console.error('[sitemap-ledger] live sitemap unreadable; ledger unchanged')
  process.exit(1)
}
if (urls.length < 1000) {
  console.error(
    `[sitemap-ledger] live sitemap has only ${urls.length} URLs; refusing to trust it`
  )
  process.exit(1)
}

function requireTmdb(flag) {
  if (process.env.NEXT_PUBLIC_TMDB_BASEURL && process.env.TMDB_HEADER_KEY)
    return
  console.error(
    `[sitemap-ledger] ${flag} needs NEXT_PUBLIC_TMDB_BASEURL and TMDB_HEADER_KEY`
  )
  process.exit(1)
}

async function tmdb(pathname, tries = 3) {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_TMDB_BASEURL}${pathname}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.TMDB_HEADER_KEY}`,
        accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    }
  )
  if (res.status !== 429 || tries <= 1) return res
  const wait = Number(res.headers.get('retry-after')) || 1
  await new Promise((resolve) => setTimeout(resolve, wait * 1000))
  return tmdb(pathname, tries - 1)
}

async function tmdbJson(pathname, params) {
  const res = await tmdb(`${pathname}?${new URLSearchParams(params)}`)
  if (!res.ok) throw new Error(`${pathname} answered ${res.status}`)
  return res.json()
}

const before = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'))
let after = mergeLedger(before, urls)

// --new-releases: add titles TMDB lists as out in the last 60 days or due in the
// next 30, per country. They join the sitemap on the next deploy, and IndexNow
// tells Bing about them then. See scripts/lib/new-releases.mjs.
if (process.argv.includes('--new-releases')) {
  requireTmdb('--new-releases')
  const countries = JSON.parse(await readFile(COUNTRIES_FILE, 'utf8'))
  const {
    urls: fresh,
    failed,
    asked,
  } = await newReleaseUrls({
    // The hubs' countries, plus the one too big to need a hub.
    countries: [...countries.map(({ code }) => code), 'US'],
    get: tmdbJson,
    origin: new URL(urls[0]).origin,
    now: Date.now(),
  })
  // One list timing out is weather; most of them failing is a bad key or URL.
  if (failed > asked / 2) {
    console.error(
      `[sitemap-ledger] ${failed} of ${asked} new-release lists failed, so the TMDB config is suspect; nothing written`
    )
    process.exit(1)
  }
  const held = after.movie.length + after.tv.length
  after = mergeLedger(after, fresh)
  console.log(
    `[sitemap-ledger] new releases: ${fresh.length} listable from ${asked - failed} of ${asked} lists, ${after.movie.length + after.tv.length - held} new to the ledger`
  )
}

const EXPORTS = {
  movie: 'movie_ids',
  tv: 'tv_series_ids',
  collection: 'collection_ids',
}

/** The newest export of `type`. Each day's is out by about 08:00 UTC. */
async function newestExport(type) {
  for (const daysBack of [0, 1, 2]) {
    const [y, m, d] = new Date(Date.now() - daysBack * 86_400_000)
      .toISOString()
      .slice(0, 10)
      .split('-')
    const name = `${EXPORTS[type]}_${m}_${d}_${y}.json.gz`
    const res = await fetch(`https://files.tmdb.org/p/exports/${name}`, {
      signal: AbortSignal.timeout(120_000),
    })
    if (!res.ok) continue
    const file = gunzipSync(Buffer.from(await res.arrayBuffer()))
    return { name, ...readExport(file.toString('utf8')) }
  }
  throw new Error(`no ${EXPORTS[type]} export in the last three days`)
}

const exports = {}
/** Both flags below read the same 100 MB of JSON, so once. */
const exportOf = (type) => (exports[type] ??= newestExport(type))

const SEEN_DAYS = 90
const isoDay = (daysBack) =>
  new Date(Date.now() - daysBack * 86_400_000).toISOString().slice(0, 10)

/** The page URLs Google (last SEEN_DAYS) and Bing have shown in results. */
async function seenUrls() {
  const engines = {
    google: async () => {
      const token = await googleAccessToken(
        JSON.parse(process.env.GSC_SERVICE_ACCOUNT_JSON)
      )
      const rows = await readGscRows(token, GSC_SITE, {
        startDate: isoDay(SEEN_DAYS),
        endDate: isoDay(1),
        dimensions: ['page'],
      })
      return rows.map((row) => row.keys[0])
    },
    bing: async () =>
      (await readBingPages(process.env.BING_API_KEY, BING_SITE)).map(
        (row) => row.Query
      ),
  }
  const read = Object.entries(engines).map(([name, pages]) =>
    pages().catch((error) => {
      // Not a red run: a title stays in the window for weeks, and SEO daily
      // reads both engines with the same keys and does fail on a dead one.
      console.warn(
        `::warning::[sitemap-ledger] ${name} pages not read: ${error.message}`
      )
      return []
    })
  )
  return (await Promise.all(read)).flat()
}

// A franchise page writes its own intro, so it needs no synopsis, only a film.
const hasFilms = (row) => row?.parts?.length > 0

// --demand: add titles search engines already show, and TMDB's popular ones a
// seventh at a time (its export ranks no franchise). See scripts/lib/demand.mjs.
if (process.argv.includes('--demand')) {
  requireTmdb('--demand')
  const seen = detailIds(await seenUrls())
  const { origin } = new URL(urls[0])
  for (const [type, section, keep] of [
    ['movie', 'movies'],
    ['tv', 'tv-shows'],
    ['collection', 'collection', hasFilms],
  ]) {
    const ranked = type !== 'collection'
    const { popular } = await exportOf(type).catch((error) => {
      console.error(`[sitemap-ledger] ${error.message}`)
      return { popular: [] }
    })
    const asked = demandIds({
      seen: seen[type],
      popular,
      listed: after[type],
      gone: after.gone[type],
      now: Date.now(),
    })
    const ask = async (id) => {
      const res = await tmdb(`${type}/${id}`)
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`${type}/${id} answered ${res.status}`)
      return res.json()
    }
    const { ids, failed } = await listableIds(asked, ask, keep)
    after = mergeLedger(
      after,
      ids.map((id) => `${origin}/${section}/${id}`)
    )
    console.log(
      `[sitemap-ledger] demand: ${seen[type].size} ${type} titles seen in search, ${popular.length} popular; asked TMDB about ${asked.length}, ${ids.length} added, ${failed} failed`
    )
    if (failed > asked.length / 2 || (ranked && !popular.length)) {
      console.error(
        `[sitemap-ledger] ${type} demand incomplete: ${failed} of ${asked.length} TMDB requests failed, ${popular.length} popular titles read from the export`
      )
      process.exitCode = 1
    }
  }
}

// --drop-deleted: hold the whole ledger against TMDB's daily id export, so a
// title TMDB deleted leaves the sitemap within a day or two and one it restored
// comes back. Until 2026-12-30 this asked about 1,500 ids of each type a day,
// which the ledger outgrew: a full pass took 47 days.

if (process.argv.includes('--drop-deleted')) {
  requireTmdb('--drop-deleted')
  const check = async (type) => {
    const { name, ids } = await exportOf(type)
    const statusOf = (id) =>
      tmdb(`${type}/${id}`).then(
        (res) => res.status,
        () => null
      )
    const listed = after[type].length
    const { ledger, deleted, returned } = await dropDeleted(
      after,
      type,
      ids,
      statusOf
    )
    after = ledger
    console.log(
      `[sitemap-ledger] checked all ${listed} ${type} ids against ${name} (${ids.size} titles); deleted: ${deleted.join(', ') || 'none'}; back: ${returned.join(', ') || 'none'}`
    )
  }
  for (const type of ['movie', 'tv', 'collection']) {
    try {
      await check(type)
    } catch (error) {
      // The day's new titles are still worth saving; the run ends red.
      console.error(
        `[sitemap-ledger] ${type} not checked for deleted titles: ${error.message}`
      )
      process.exitCode = 1
    }
  }
}
const count = (l) =>
  ['movie', 'tv', 'collection'].reduce((n, key) => n + (l[key]?.length ?? 0), 0)
await writeFile(FILE, `${JSON.stringify(after)}\n`)
console.log(
  `[sitemap-ledger] ${urls.length} live URLs; ledger ${count(before)} → ${count(after)} titles`
)
