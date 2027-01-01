// Who spends the Worker's invocations: route prefix x user-agent.
//
//   pnpm cf:mix [hours]
//
// `cf:cpu` says WHICH routes cost; this says WHO asks. A request the Worker
// answers has `cacheStatus: none` (assets are hit/miss, a WAF refusal is none
// with a 403), so the filter is none + status < 400. Counts come from sampled
// adaptive groups, eyeball only: good for ranking, not for billing, and
// `cf:health` stays the invocation number. /cdn-cgi/ is left out: Cloudflare answers it
// itself, and it was a quarter of the total on 2027-01-01. Measured 2026-12-04: Claude-SearchBot
// was 3,864 /api/media/ calls a day, every id distinct, no page fetched.

import { loadLocalEnv } from './load-env.mjs'

const UA_NAMES =
  /googlebot|bingbot|claude-searchbot|claudebot|meta-webindexer|meta-externalagent|gptbot|oai-searchbot|chatgpt-user|perplexity\w*|applebot|duckduckbot|amazonbot|bytespider|ccbot|barkrowler|exabot|semrush\w*|ahrefs\w*|petalbot|yandex\w*|curl|python\S*|go-http\S*/i

/**
 * How a crawler nobody listed gives its name: "compatible; Name/1.0", or a word ending in
 * bot, crawler or spider. CUBOT is a phone. Without this, Epochal-Search and its 8,000 a day
 * read as "browser-ish" until somebody printed the raw strings (2027-01-01).
 */
const UNLISTED = [
  /compatible;\s*(?!msie)([a-z][\w.-]*)/i,
  /\b(?!cubot)([\w.-]{2,}(?:bot|crawler|spider))\b/i,
]

/** The crawler or client name inside a user-agent string. */
export const uaName = (ua) => {
  const text = ua ?? ''
  const named = text.match(UA_NAMES)
  if (named) return named[0].toLowerCase()
  for (const pattern of UNLISTED) {
    const match = text.match(pattern)
    if (match) return match[1].toLowerCase()
  }
  if (/mozilla/i.test(text)) return 'browser-ish'
  return text.match(/^[a-z][\w.-]*/i)?.[0].toLowerCase() ?? 'other'
}

/** `/api/media/movie/550` -> `/api/media`, `/movies/550` -> `/movies/`. */
export const routeOf = (p) => {
  const [a, b] = p.split('/').filter(Boolean)
  if (!a) return '/'
  if (a === 'api') return `/api/${(b ?? '').split('.')[0].replace(/\d+/g, '#')}`
  return `/${a}/`
}

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')

async function main() {
  loadLocalEnv()
  const TOKEN = process.env.CLOUDFLARE_API_TOKEN
  const HOURS = Number(process.argv[2]) || 24
  if (!TOKEN)
    throw new Error('Set CLOUDFLARE_API_TOKEN (or put it in .env.local).')
  const headers = {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
  }
  const zones = await fetch(
    `https://api.cloudflare.com/client/v4/zones?name=${process.env.CF_ZONE_NAME || 'reely.space'}`,
    { headers }
  ).then((r) => r.json())
  const zone = zones.result[0].id
  const filter =
    `datetime_geq:"${iso(Date.now() - HOURS * 3600e3)}",datetime_leq:"${iso(Date.now())}"` +
    `,requestSource:"eyeball",cacheStatus:"none",edgeResponseStatus_lt:400` +
    `,clientRequestPath_notlike:"/cdn-cgi/%"`
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query: `query{viewer{zones(filter:{zoneTag:"${zone}"}){
        httpRequestsAdaptiveGroups(limit:10000,filter:{${filter}},orderBy:[count_DESC]){
          count dimensions{userAgent clientRequestPath}}}}}`,
    }),
  }).then((r) => r.json())
  if (res.errors?.length)
    throw new Error(res.errors.map((e) => e.message).join(' | '))

  const cells = new Map()
  let total = 0
  for (const { count, dimensions: d } of res.data.viewer.zones[0]
    .httpRequestsAdaptiveGroups) {
    const key = `${routeOf(d.clientRequestPath)}\t${uaName(d.userAgent)}`
    cells.set(key, (cells.get(key) ?? 0) + count)
    total += count
  }
  console.log(`Worker-answered eyeball requests, last ${HOURS}h: ${total}\n`)
  console.log('route\tuser-agent\tcount\tshare')
  for (const [k, n] of [...cells].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
    console.log(`${k}\t${n}\t${((n / total) * 100).toFixed(1)}%`)
  }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
