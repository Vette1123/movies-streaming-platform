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

import { liveSitemapUrls } from './lib/indexnow.mjs'
import { newReleaseUrls } from './lib/new-releases.mjs'
import {
  compareWithExport,
  exportedIds,
  mergeLedger,
  settleGone,
} from './lib/sitemap-ledger.mjs'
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

const tmdb = (pathname) =>
  fetch(`${process.env.NEXT_PUBLIC_TMDB_BASEURL}${pathname}`, {
    headers: {
      Authorization: `Bearer ${process.env.TMDB_HEADER_KEY}`,
      accept: 'application/json',
    },
    signal: AbortSignal.timeout(10_000),
  })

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

// --drop-deleted: hold the whole ledger against TMDB's daily id export, so a
// title TMDB deleted leaves the sitemap the next day and one it restored comes
// back. The export only names suspects: each is then asked for by id, and only a
// 404 drops it and only a 200 returns it, so a TMDB outage can never empty the
// sitemap. Until 2026-12-30 this asked about 1,500 ids of each type a day, which
// the ledger outgrew: a full pass took 47 days.
const EXPORTS = { movie: 'movie_ids', tv: 'tv_series_ids' }
// More of the ledger missing than this means a broken export, not deleted
// titles: 47 days of deletions were 0.05% of it.
const MAX_MISSING_SHARE = 0.01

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
    return { name, ids: exportedIds(file.toString('utf8')) }
  }
  throw new Error(`no ${EXPORTS[type]} export in the last three days`)
}

/** Those of `ids` that TMDB answers with `status`. */
async function answering(type, ids, status) {
  const hits = []
  for (let i = 0; i < ids.length; i += 8) {
    const batch = ids.slice(i, i + 8)
    const found = await Promise.all(
      batch.map((id) => tmdb(`${type}/${id}`).catch(() => null))
    )
    hits.push(...batch.filter((_, j) => found[j]?.status === status))
  }
  return hits
}

if (process.argv.includes('--drop-deleted')) {
  requireTmdb('--drop-deleted')
  const types = /** @type {const} */ (['movie', 'tv'])
  const exports = await Promise.all(types.map(newestExport))
  for (const [i, type] of types.entries()) {
    const { name, ids } = exports[i]
    const listed = after[type].length
    const { missing, returned } = compareWithExport(after, type, ids)
    if (missing.length > listed * MAX_MISSING_SHARE) {
      console.error(
        `[sitemap-ledger] ${missing.length} of ${listed} ${type} ids are not in ${name}, past ${MAX_MISSING_SHARE * 100}%, so the export is suspect; nothing written`
      )
      process.exit(1)
    }
    const settled = {
      deleted: await answering(type, missing, 404),
      returned: await answering(type, returned, 200),
    }
    after = settleGone(after, type, settled)
    console.log(
      `[sitemap-ledger] checked all ${listed} ${type} ids against ${name} (${ids.size} titles); deleted: ${settled.deleted.join(', ') || 'none'}; back: ${settled.returned.join(', ') || 'none'}`
    )
  }
}
const count = (l) => (l.movie?.length ?? 0) + (l.tv?.length ?? 0)
await writeFile(FILE, `${JSON.stringify(after)}\n`)
console.log(
  `[sitemap-ledger] ${urls.length} live URLs; ledger ${count(before)} → ${count(after)} titles`
)
