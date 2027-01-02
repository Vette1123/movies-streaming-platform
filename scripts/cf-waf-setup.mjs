// One-shot Cloudflare WAF setup for reely.space.
//
// What this configures (all free-plan features):
//   1. Custom rule: allowlist social scrapers + search bots (skip later WAF/RL)
//   2. Custom rule: challenge obvious scraper UAs (python-requests, curl, etc.)
//   2b. Custom rule: challenge non-browser clients on detail pages — the one
//      route that actually costs Worker CPU. See CHALLENGE_DETAIL_SCRAPERS_RULE.
//   3. Rate limit: 120 req/10s per IP across detail/collection/media API paths
//      and /api/device/start (high on purpose - see RATELIMIT_RULE: must clear
//      Next.js prefetch bursts; device/start has a tighter code-level budget)
//   4. Bot Fight Mode: DISABLED — free-plan Bot Fight Mode runs outside the WAF
//      phases and CANNOT be bypassed by the skip/allow rule below, so it
//      challenges Googlebot/GSC and breaks sitemap fetching + indexing. Scraper
//      defense is handled by the BLOCK_RULE + rate limit instead.
//   5. Dynamic redirect: 301 apex (reely.space/*) → www.reely.space/*
//      Needs Zone.Dynamic Redirect: Edit on the API token — NOT Transform
//      Rules, which is a separate permission that does not cover redirects.
//      Measured on this token: `http_request_transform` reads fine (404, phase
//      simply not created) while `http_request_dynamic_redirect` is a flat 403.
//   6. Cache rule: marks /, /disclaimer, /movies and /tv-shows CDN-eligible.
//      MEASURED NO-OP on this zone — CF does not edge-cache Worker responses,
//      and every one of those paths is Worker-served. Kept and documented at
//      CACHE_RULE; do not count on it as the CPU defence, because it isn't one.
//   7. Tiered Cache (free on all plans): edge misses consult an upper-tier data
//      center before the origin Worker, so a cold render happens in a few tier
//      colos instead of independently across all ~300 edge locations.
//   8. TLS hardening: minimum TLS 1.2, SSL mode Full (Strict), and HSTS at 6
//      months + includeSubDomains (no preload). See the step for the reasoning
//      on each, especially why preload stays off.
//   9. Web Analytics auto-install: OFF. Its beacon POSTs to /cdn-cgi/rum, which
//      is 1,042 Worker invocations/day answering 405 for a product we do not
//      read. PostHog is the analytics source. Needs a permission this token
//      deliberately does not carry — see the step.
//
// Idempotent — managed rules are identified by description prefix "[reely-waf]"
// and replaced on each run. Any other custom rules in the zone are preserved.
//
// Usage:
//   CLOUDFLARE_API_TOKEN=<token> pnpm waf:apply
//   CLOUDFLARE_API_TOKEN=<token> CF_ZONE_NAME=reely.space pnpm waf:apply
//
// Token needs these zone-level permissions on reely.space:
//   - Zone.Zone Settings: Edit    (Tiered Cache, min TLS, SSL mode, HSTS)
//   - Zone.Zone WAF: Edit         (custom rules + rate limit)
//   - Zone.Transform Rules: Edit  (the Vary-strip that makes the edge cache
//                                  actually cache — without it the step ✗-skips
//                                  and nothing on this zone is edge-cacheable)
//   - Zone.Dynamic Redirect: Edit (apex→www 301. A DIFFERENT permission from
//                                  Transform Rules; a token holding only the
//                                  latter gets 403 on the redirect phase and the
//                                  apex keeps getting indexed as a duplicate of
//                                  www. An already-created rule keeps working —
//                                  the permission gates changing it, so the ✗ is
//                                  "cannot re-assert", not "redirect is down")
//   - Zone.Cache Rules: Edit      (edge-cache rule — the 10ms-CPU defence)
//   - Zone.Bot Management: Edit   (optional, for Bot Fight Mode toggle)

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { AI_CRAWLER_UAS } from './lib/ai-crawlers.mjs'
import { challengeExpr } from './lib/challenge.mjs'
import { cloudAsnExpr, trustedBotExpr } from './lib/cloud-asn.mjs'
import { CRAWLER_THROTTLE_EXPR } from './lib/crawler-throttle.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

const TOKEN = process.env.CLOUDFLARE_API_TOKEN
const ZONE_NAME = process.env.CF_ZONE_NAME || 'reely.space'
const TAG = '[reely-waf]'

/** Custom rules allowed in one phase on the free plan. A sixth fails the PUT. */
const MAX_CUSTOM_RULES = 5

if (!TOKEN) {
  console.error('Set CLOUDFLARE_API_TOKEN before running.')
  process.exit(1)
}

async function cf(path, init = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  })
  const json = await res.json()
  if (!res.ok || json.success === false) {
    const errs = (json.errors || [])
      .map((e) => `${e.code}: ${e.message}`)
      .join('; ')
    throw new Error(
      `${init.method || 'GET'} ${path} → ${res.status} ${errs || JSON.stringify(json)}`
    )
  }
  return json.result
}

async function getOrCreatePhaseEntrypoint(zoneId, phase) {
  try {
    return await cf(`/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`)
  } catch (err) {
    // CF returns HTTP 200 + error code 10003 when the phase entrypoint hasn't
    // been created yet, so we match the error code/text rather than a status.
    const msg = String(err)
    const missing =
      msg.includes('404') ||
      msg.includes('10003') ||
      msg.includes('could not find entrypoint')
    if (!missing) throw err
  }
  return cf(`/zones/${zoneId}/rulesets`, {
    method: 'POST',
    body: JSON.stringify({
      name: `reely-${phase}`,
      kind: 'zone',
      phase,
      rules: [],
    }),
  })
}

function stripManaged(rules) {
  return (rules || []).filter((r) => !(r.description || '').startsWith(TAG))
}

function cleanRule(r) {
  const out = {
    description: r.description,
    expression: r.expression,
    action: r.action,
    enabled: r.enabled !== false,
  }
  if (r.action_parameters) out.action_parameters = r.action_parameters
  if (r.ratelimit) out.ratelimit = r.ratelimit
  return out
}

async function putRuleset(zoneId, ruleset, managedRules, opts = {}) {
  const { position = 'top', replaceAll = false } = opts
  const others = replaceAll ? [] : stripManaged(ruleset.rules).map(cleanRule)
  const ours = managedRules.map(cleanRule)
  const rules = position === 'top' ? [...ours, ...others] : [...others, ...ours]
  await cf(`/zones/${zoneId}/rulesets/${ruleset.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      name: ruleset.name,
      description: ruleset.description || '',
      kind: ruleset.kind,
      phase: ruleset.phase,
      rules,
    }),
  })
}

const SCRAPER_UAS = [
  'WhatsApp',
  'facebookexternalhit',
  'Facebot',
  'Twitterbot',
  'TelegramBot',
  'Slackbot',
  'Slack-ImgProxy',
  'Discordbot',
  'LinkedInBot',
  'Applebot',
  'redditbot',
  'Pinterest',
  'WordPress',
  'Googlebot',
  'bingbot',
  'DuckDuckBot',
  // AI search and assistant crawlers (config/ai-crawlers.json). Cloudflare does
  // not verify all of them, and an unverified one with no browser UA is exactly
  // what CHALLENGE_DETAIL_SCRAPERS_RULE challenges — on the detail pages they
  // would cite. A crawler cannot solve a challenge.
  ...AI_CRAWLER_UAS,
  // No YandexBot. It sat here until 2026-09-01, when it was refused in
  // config/blocked-crawlers.json for taking ~26,000 requests/day against an
  // English catalogue with no Crawl-delay support. BLOCK_RULE_FIRST is ahead of
  // this rule so the block wins either way, but a token that says "allow" in the
  // allowlist is a trap for whoever reorders the ruleset next.
]

// `HeadlessChrome` is deliberately NOT here. It is the only token on this list
// that identifies a real browser engine, and the clients that send it are the
// ones that have to render this site to do their job: Google's OAuth brand
// review, Lighthouse, link previewers, uptime checkers. Challenging it cost
// three rejected verification rounds — the reviewer got the document, then a 403
// on every script, stylesheet and image, and reported a homepage that names
// nothing and explains nothing, which is exactly what an unhydrated shell is.
// A scraper that wants to hide sends a normal Chrome UA anyway; this token only
// ever caught the honest ones.
const BLOCK_UAS = [
  'python-requests',
  'scrapy',
  'Go-http-client',
  'node-fetch',
  'axios/',
  'okhttp',
  'PhantomJS',
  'wget/',
  'curl/',
]

const orExpr = (frags) =>
  frags.map((f) => `(http.user_agent contains "${f}")`).join(' or ')

/**
 * Extensions this site cannot serve, dropped at the edge.
 *
 * `not_found_handling: "none"` in wrangler.jsonc sends every unmatched path to
 * the Worker so a non-prerendered detail id can be answered — which also means
 * every junk request is a Worker invocation against the 100k/day cap. Measured
 * over 23h: ~1,700 requests for bare TMDB image paths (Googlebot-Image retrying
 * URLs this site has never emitted; every real image URL points at wsrv) and
 * ~330 PHP/WordPress probes. That was ~10% of all invocations spent producing
 * 404s.
 *
 * The export contains zero .jpg/.jpeg and zero .php/.asp files — checked, not
 * assumed — so nothing legitimate can match. Icons are .png and .ico and are
 * deliberately NOT listed: those exist.
 *
 * Kept AHEAD of ALLOW_RULE on purpose. ALLOW_RULE skips the rest of the ruleset
 * for verified bots, and the biggest single source here IS a verified bot
 * (Googlebot-Image), so behind the allowlist this rule would never fire on the
 * traffic it was written for. The `cf.client.bot` carve-out below is therefore
 * inside this rule's own expression rather than delegated to the allowlist.
 */

// Attack probes. Nothing legitimate ever requests these — verified crawler or
// not — so they are blocked unconditionally. Googlebot has never asked for one.
const PROBE_EXTENSIONS = [
  '.php',
  '.asp',
  '.aspx',
  '.cgi',
  '.env',
  '.sql',
  '.bak',
]

// Stale and mis-split image URLs (a crawler splitting an old CDN srcset on the
// commas inside it, or replaying a hash from a long-dead deploy). Blocked too —
// but NOT for verified crawlers. A 403 tells Googlebot "forbidden", which shows
// up in Search Console as "Blocked due to access forbidden" and is a worse
// signal than the truth: the URL simply does not exist. Measured 2026-08-03:
// Googlebot-Image 14/day and bingbot 13/day were getting 403 here where a 404 is
// the correct answer. Letting verified bots through costs one Worker invocation
// each (~30/day against a 100k cap) and buys a clean, honest 404.
const DEAD_IMAGE_EXTENSIONS = ['.jpg', '.jpeg']

/**
 * The share card (lib/og/mosaic.ts), exempt like CALENDAR_PREFIX: what fetches
 * the SVG is wsrv's rasteriser, not a browser. It reads public poster art and
 * nothing else. The picture itself is /api/og/card.jpg, the one .jpg path this
 * site answers, so the dead-image rule below has to let it through too.
 */
const OG_CARD_PREFIX = '/api/og/'

const endsWithAny = (extensions) =>
  extensions
    .map((ext) => `ends_with(http.request.uri.path, "${ext}")`)
    .join(' or ')

const DEAD_EXTENSION_EXPR =
  `(${endsWithAny(PROBE_EXTENSIONS)})` +
  ` or ((${endsWithAny(DEAD_IMAGE_EXTENSIONS)}) and not cf.client.bot` +
  ` and not starts_with(http.request.uri.path, "${OG_CARD_PREFIX}"))`

// Crawlers this site refuses, enforced rather than requested.
//
// The tokens come from config/blocked-crawlers.json, which is also what
// app/robots.ts builds its Disallow groups from — one list, two enforcers. They
// were two hand-written lists until 2026-09-01 and the drift had a price:
// Amzn-SearchBot was disallowed in robots.txt on 31 Aug, ignored it, and was
// still spending ~4,100 Worker invocations a day 24 hours later.
//
// This has to sit ABOVE ALLOW_RULE. That rule skips the whole `waf` product for
// anything `cf.client.bot` marks as a verified bot, and Cloudflare verifies
// Amazon's and Yandex's crawlers — a rule placed after it would never fire.
//
// Deliberately a block, not a challenge: a crawler cannot solve a challenge, so
// a challenge would burn the same edge work on every request forever. A 403 to
// a crawler whose robots.txt entry already says no is the honest answer, and it
// is the answer a well-behaved crawler backs off from.
//
// What is NOT here, and must never be: Googlebot, bingbot, DuckDuckBot,
// Applebot, the social unfurlers, and the AI *search* crawlers that cite a page
// to a person. `pnpm cf:health` fails if any search crawler it grades takes a
// 403 — keep that list and this one consistent when either moves.
const blockedCrawlers = JSON.parse(
  fs.readFileSync(path.join(root, 'config/blocked-crawlers.json'), 'utf8')
)
const BLOCKED_CRAWLER_UAS = [
  ...blockedCrawlers.seoTools,
  ...blockedCrawlers.aiTraining,
  ...blockedCrawlers.noReferral,
]

/**
 * Our own CI, reading our own site. The deploy's IndexNow diff fetches ~1,000
 * live pages from GitHub Actions, which is Azure — AS8075, refused by the
 * cloud-ASN block since 2026-11-19. Every page 403'd, was retried four times,
 * and the deploy sat in `deploy:full` for 40 minutes. A secret header
 * (CI_WAF_BYPASS, in .env.local and the repo secrets) is the one thing a
 * scraper cannot copy from a UA list. Required: applying without it would strip
 * CI's pass and stall the next deploy the same way.
 */
export const CI_HEADER = 'x-reely-ci'

function ciBypassExpr() {
  const secret = process.env.CI_WAF_BYPASS
  if (!secret || !/^[A-Za-z0-9]{32,}$/.test(secret)) {
    throw new Error(
      'CI_WAF_BYPASS is unset or not 32+ alphanumerics. It lives in .env.local and the CI_WAF_BYPASS repo secret.'
    )
  }
  return `any(http.request.headers["${CI_HEADER}"][*] eq "${secret}")`
}

const ALLOW_RULE = {
  description: `${TAG} allow social scrapers and verified search bots`,
  // `cf.client.bot` is true for bots Cloudflare verified via reverse DNS
  // (Googlebot, Bingbot, etc.). Including it lets verified-bot infra bypass the
  // rate limit and Super Bot Fight Mode phases. NOTE: it does NOT exempt them
  // from free-plan Bot Fight Mode (that runs before these phases) — which is
  // why Bot Fight Mode is kept disabled below.
  // A verified bot on a cloud network must also name itself to skip (see
  // trustedBotExpr): the 2026-11-20 fleet was verified and anonymous.
  expression: `${trustedBotExpr()} or ${orExpr(SCRAPER_UAS)} or ${ciBypassExpr()}`,
  action: 'skip',
  action_parameters: {
    ruleset: 'current',
    phases: ['http_ratelimit', 'http_request_sbfm'],
    products: [
      'bic',
      'hot',
      'rateLimit',
      'securityLevel',
      'uaBlock',
      'waf',
      'zoneLockdown',
    ],
  },
}

/**
 * The pages an automated reviewer has to be able to read, exempt from the
 * user-agent challenge below.
 *
 * Google's OAuth brand review drives a headless browser and rejected this app
 * three times for a homepage that "does not explain the purpose of your app"
 * and an app name that "does not match the app name on your homepage". Both
 * described the challenge page it was actually served, not the site.
 *
 * Exempting these costs nothing that the challenge was buying: every one is a
 * prerendered static asset, matched before the Worker ever runs, so a headless
 * client reading them consumes no CPU and no invocation. The rule still guards
 * everything expensive — the detail and collection routes keep their own
 * stricter browser-token rule below.
 */
const REVIEW_PATHS = ['/', '/privacy', '/terms', '/disclaimer', '/support']

const EXEMPT_PATHS = REVIEW_PATHS

/**
 * The supporter calendar feed, exempt because what calls it is a machine.
 *
 * What polls it is Google Calendar's fetcher, Apple's, or Outlook's — machines
 * with their own user-agents, none of which is a browser and one of which sends
 * none at all. A managed challenge for any of them is an HTML page where a
 * calendar expected an .ics, and the subscription goes permanently red with no
 * way for the supporter to fix it. A prefix rather than a path because the
 * credential is IN the path.
 *
 * Nothing is given away by exempting it: the token is 128 bits, unguessable, and
 * checked against a UNIQUE index, so an unauthenticated request costs one
 * indexed lookup and returns an empty calendar.
 */
const CALENDAR_PREFIX = '/api/calendar/'

/**
 * Own-library ingest (scripts/library-ingest.mjs). Same exemptions, same
 * reason: the caller is our own script, machine to machine, uploading a
 * title's HLS chunks. Nothing is given away — the route demands the
 * LIBRARY_INGEST_TOKEN secret on every call, and a request without it costs
 * one constant-time compare.
 */
const LIBRARY_INGEST_PREFIX = '/api/library/ingest'

const NOT_MACHINE_PATH =
  `not starts_with(http.request.uri.path, "${CALENDAR_PREFIX}")` +
  ` and not starts_with(http.request.uri.path, "${OG_CARD_PREFIX}")` +
  ` and not starts_with(http.request.uri.path, "${LIBRARY_INGEST_PREFIX}")`

// The third refusal: a verified crawler on an /api/ path robots.txt refuses it.
// meta-webindexer renders detail pages with JS and runs the client's own calls
// — /api/stream/health and /api/season-details, ~5,000 Worker invocations on
// 2026-12-03/04 — though robots.txt disallows /api/. Googlebot and bingbot obey
// that line, so this never reaches them; the fallback shells' data
// (config/crawler-api-allow.json, the same file robots.ts allows) and the
// machine-called prefixes stay open. scripts/lib/crawler-403.mjs mirrors this,
// so cf-health does not grade the refusal as an outage.
const crawlerApiAllow = JSON.parse(
  fs.readFileSync(path.join(root, 'config/crawler-api-allow.json'), 'utf8')
)
const crawlerNoApi = JSON.parse(
  fs.readFileSync(path.join(root, 'config/crawler-no-api.json'), 'utf8')
)
const CRAWLER_OFF_API_EXPR =
  'cf.client.bot and starts_with(http.request.uri.path, "/api/")' +
  crawlerApiAllow
    .map((prefix) => ` and not starts_with(http.request.uri.path, "${prefix}")`)
    .join('') +
  ` and ${NOT_MACHINE_PATH}`

// The fourth: a named search crawler on ANY /api/ path, shell data included
// (config/crawler-no-api.json, robots.txt's matching group). Not gated on
// cf.client.bot: its own user-agent is the whole test.
const CRAWLER_NO_API_EXPR =
  `(${orExpr(crawlerNoApi.userAgents)})` +
  ` and starts_with(http.request.uri.path, "/api/")` +
  ` and ${NOT_MACHINE_PATH}`

// The fifth: a wanted crawler that ignores Crawl-delay, held to a random share
// of its requests (config/crawler-throttle.json, scripts/lib/crawler-throttle.mjs).

// One rule, five refusals, because the free plan allows FIVE custom rules in the
// http_request_firewall_custom phase and no more. A sixth is not "ignored": the
// PUT is rejected whole with `50001: exceeded the maximum number of rules in the
// phase: 6 out of 5`, so the ruleset stays exactly as it was and every other
// change in the same run — a challenge escalated to a block, a new token — never
// lands either. This shipped as a sixth rule on 2026-09-01 and cost half a day
// of Yandex and Amzn-SearchBot crawling that the code said was blocked.
//
// The two halves belong together anyway: both are `block`, and both have to sit
// AHEAD of ALLOW_RULE, which skips the whole `waf` product for `cf.client.bot` —
// Cloudflare verifies Googlebot-Image (the dead-image half) and Amazon's and
// Yandex's crawlers (this half) alike.
const BLOCK_RULE_FIRST = {
  description: `${TAG} block dead extensions and crawlers robots.txt disallows`,
  expression:
    `(${DEAD_EXTENSION_EXPR}) or (${orExpr(BLOCKED_CRAWLER_UAS)})` +
    ` or (${CRAWLER_OFF_API_EXPR}) or (${CRAWLER_NO_API_EXPR})` +
    ` or (${CRAWLER_THROTTLE_EXPR})`,
  action: 'block',
}

/**
 * Machine-called custom domains in this zone, exempt from the site's WAF.
 *
 * play.reely.space lives in THIS zone, so every rule below applies to it too
 * once the hostname is attached — and the player is machine-called in ways
 * the site never is: the site's worker and probe scripts POST its routes with
 * no user-agent at all (to them a challenge page is an error object), and a
 * supporter's playback must not hinge on solving a puzzle the site's tail
 * pages needed. Nothing is given away: every player route demands a signed
 * ticket, and its page shell is one static asset.
 *
 * relay.reely.space is relay 1's public front (a pipe worker in front of the
 * Oracle VM since 2026-11-19, Netlify before that). Every caller is a
 * machine too — the player worker, the site's health gate, the canary — plus
 * the video element's Range fetches; a challenge there kills playback the
 * same way it would on play.reely.space. relay-b.reely.space is the same
 * pipe in front of the Netlify fallback, with the same callers.
 *
 * origin-b.reely.space is relay 1's VM home behind a Cloudflare Tunnel
 * (2026-11-19). Only the relay front and the canary call it, both machines;
 * it is exactly as exposed as the Netlify origin it replaced.
 *
 * SHIP THIS BEFORE a hostname is attached — after attachment every rule
 * below would already apply to it.
 */
const PLAY_HOST_EXEMPT =
  'not (http.host in {"play.reely.space" "relay.reely.space" "relay-b.reely.space" "origin-b.reely.space"})'

/**
 * Everything a page needs in order to BE a page.
 *
 * Exempting the documents alone was half a fix and looked like a whole one: the
 * reviewer got `/` with a 200 and then a 403 on every chunk, stylesheet, icon
 * and image under it, so what it rendered was an unhydrated shell with no name
 * and no copy on it — the same two findings, now caused by the sub-resources
 * instead of the document. Measured after the first fix: `/` 200,
 * `/_next/static/chunks/*.js` 403, `/site.webmanifest` 403,
 * `/opengraph-image.png` 403, `/favicon.ico` 403.
 *
 * None of these can cost anything to serve. They are static assets matched
 * before the Worker, and a client that can already read the HTML gains nothing
 * from being denied the CSS.
 */
const ASSET_EXTENSIONS = [
  '.js',
  '.css',
  '.png',
  '.svg',
  '.ico',
  '.webmanifest',
  '.woff2',
  '.txt',
  '.xml',
  '.json',
  '.avif',
  '.webp',
]

const assetExpr = () =>
  [
    'starts_with(http.request.uri.path, "/_next/")',
    ...ASSET_EXTENSIONS.map(
      (ext) => `ends_with(http.request.uri.path, "${ext}")`
    ),
  ].join(' or ')

const notAnyPath = (paths) =>
  `not (${paths.map((p) => `http.request.uri.path eq "${p}"`).join(' or ')})`

const BLOCK_RULE = {
  description: `${TAG} challenge obvious scraper user-agents`,
  expression:
    `((${orExpr(BLOCK_UAS)}) or (http.user_agent eq ""))` +
    ` and ${notAnyPath(EXEMPT_PATHS)}` +
    ` and ${NOT_MACHINE_PATH}` +
    ` and ${PLAY_HOST_EXEMPT}` +
    ` and not (${assetExpr()})`,
  action: 'managed_challenge',
}

/**
 * Scrapers that pass a "looks like a browser" UA check by sending a browser string nobody still runs.
 *
 * That check asks "does this look like a browser", which a scraper answers by
 * copying one. Measured over 24h on 2026-08-31, ONE frozen user-agent string —
 * Firefox 121, shipped December 2023 — accounted for 7,935 Worker invocations,
 * 12% of the whole 100,000/day free-plan budget and 93% of all unverified tail
 * traffic. It walks `/movies/<id>` across the TMDB id space from a spread of
 * IPs, so the per-IP rate limit never sees enough from any one of them to fire.
 *
 * Re-measured 2026-09-01: it is a FLEET, and one string was a tenth of it. Ten
 * frozen fingerprints — Chrome 118/119/120, Edge 119/120, Firefox 120/121, all
 * shipped in late 2023 — took 347,061 of 574,868 eyeball requests that day, 61%
 * of everything the zone served. Their counts land within 6% of each other
 * (37,061 down to 34,600, with the already-listed Firefox 121 trailing at
 * 22,049 because the detail-page rule below was catching part of it), which is
 * what a rotation over a fixed list looks like; the next non-fleet stale string
 * after them is 825 requests. Between them they spent ~45,000 Worker
 * invocations a day — 25,152 of the 26,086 calls to `/api/media/` and most of
 * the tail-id page traffic — against a 100,000/day cap the site was already
 * using 91% of.
 *
 * Matched on the FULL string, not on `Firefox/121`: the point is that the whole
 * fingerprint is frozen, and an exact match cannot catch a real reader who
 * happens to be a few versions behind. `managed_challenge`, like every other
 * rule here — a genuine straggler on a three-year-old browser gets a puzzle and
 * still reaches the page.
 *
 * Add to this list only with a measurement. `pnpm cf:cpu` shows the routes;
 * for the strings, group `httpRequestsAdaptiveGroups` by `userAgent` — a fleet
 * shows up as a cluster of near-equal counts with a cliff underneath it.
 */
const STALE_BROWSER_UAS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:121.0) Gecko/20100101 Firefox/121.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36 Edg/119.0.0.0',
  // 2026-11-25: 20,821 requests on 24 Nov, #2 string in the zone, all of it in two US bursts
  // (21:00 and 05:00 UTC) that pushed TMDB into 503s Googlebot, Applebot and Bingbot caught;
  // absent from the quiet hours. Malformed: since UA reduction a real Chrome sends `131.0.0.0`.
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
]

const uaEqAny = (uas) =>
  uas.map((ua) => `(http.user_agent eq "${ua}")`).join(' or ')

// A frozen fingerprint is not a detail-page problem, so it does not belong in a
// detail-page rule. The fleet's biggest single line item was `/api/media/` —
// the shell's own payload fetch, one Worker invocation per tail page it
// rendered — which the detail-path rule never looked at. Scoped like BLOCK_RULE
// instead: everything except the review paths, the machine-called calendar feed
// and static assets. Assets stay exempt because they cost no invocations and a
// directory's server-side icon fetch must keep working (see assetExpr()).
// Escalated from `managed_challenge` to `block` on 2026-09-01, the same day the
// rule shipped. A managed challenge issues a `cf_clearance` cookie that is good
// for 30 minutes, and this fleet solves it: 40 minutes after the rule went live
// the ten strings were still taking ~400 requests against `/movies/*` — every
// one of them a Worker invocation, because a tail id is the one route that is
// not a static asset. Whatever is behind those strings runs enough of a browser
// to pass, so the challenge is not a filter, it is a toll booth we pay.
//
// A real person on one of these exact builds (Chrome 118-120, Edge 119-120,
// Firefox 120-121, all shipped in late 2023) would get a 403 on detail pages
// and API calls. That is the trade, taken knowingly: the ten strings were 61%
// of the entire zone, their daily counts sit within 6% of each other, and no
// browser on that list has been current for two years.
//
// Also carries the cloud-ASN block (scripts/lib/cloud-asn.mjs) since
// 2026-11-19: same action, same position, and the free plan's five custom rules
// are all spent, so it is an `or` here rather than a sixth rule.
const BLOCK_FROZEN_UAS_RULE = {
  description: `${TAG} block frozen scraper fingerprints and cloud scrapers`,
  expression:
    `(((${uaEqAny(STALE_BROWSER_UAS)})` +
    ` and ${notAnyPath(EXEMPT_PATHS)}` +
    ` and ${NOT_MACHINE_PATH}` +
    ` and not (${assetExpr()}))` +
    ` or (${cloudAsnExpr()}))` +
    ` and ${PLAY_HOST_EXEMPT}`,
  action: 'block',
}

// The detail pages are the only genuinely expensive route on this site, and only
// for ids outside the prerender set: Cloudflare does not edge-cache Worker HTML
// (CACHE_RULE below is a no-op for it — measured, no cf-cache-status on any HTML
// response, homepage included), and the incremental cache is read-only, so a
// non-prerendered id re-renders on the Worker on EVERY hit at 0.7-5.4s. That is
// what drives the free-plan CPU kills.
//
// The traffic doing it is not human. Of 2,193 5xx responses sampled over 2h,
// exactly 18 came from Chrome; the rest were unclassifiable user-agents walking
// TMDB ids (1,109 US / 411 SG / 408 EG). Widening the prerender set helps the
// head of the distribution but cannot bound an enumeration of the id space, so
// challenge the enumerators instead.
//
// Deliberately narrow, because a false positive here costs a real page view:
//   - detail + collection paths only — the homepage, browse lists and genre
//     pages are all prerendered and cheap, so they're left alone entirely;
//   - genre paths excluded (they start with the same prefix, and their
//     infinite-scroll fires server actions at these very paths);
//   - anything with a browser UA passes untouched;
//   - `not cf.client.bot` keeps verified crawlers out of it. ALLOW_RULE already
//     skips the rest of this ruleset for them and for the social scrapers, so
//     this is belt-and-braces — but it survives a future reorder, which the
//     ordering alone would not.
// managed_challenge, not block: a misclassified real client gets a puzzle and
// still reaches the page, rather than a door in the face.
//
// 2026-11-19: no longer "non-browser clients" only. Every client on the
// Worker-billed pages and public APIs answers it, browser UA or not, because
// the fleet that hit 93% of the cap wore real Chrome strings. What is covered
// and why lives in scripts/lib/challenge.mjs.
const CHALLENGE_DETAIL_SCRAPERS_RULE = {
  description: `${TAG} challenge every client on Worker pages and public APIs`,
  expression: challengeExpr({
    assetExpr: assetExpr(),
    hostExempt: PLAY_HOST_EXEMPT,
  }),
  action: 'managed_challenge',
}

const RATELIMIT_RULE = {
  description: `${TAG} rate limit scrapers and device sign-in`,
  // Free plan doesn't allow `matches` (regex) in rate-limit expressions;
  // starts_with is the closest. `/movies` and `/tv-shows` (list pages) don't
  // have a trailing slash, so they're not caught - only detail pages match.
  // BUT `/movies/genre/<slug>` and `/tv-shows/genre/<slug>` also start with
  // `/movies/`/`/tv-shows/`, so without the `and not (...genre)` exclusion the
  // genre browse pages share this detail bucket - and their infinite-scroll
  // pagination fires server-action POSTs to the SAME path, which can trip the
  // limit and silently kill "load more" on scroll. Exclude genre paths (still
  // just starts_with, so free-plan compatible).
  //
  // /api/device/start rides the same single rule because the free plan allows
  // only one rate-limit rule: 120/10s caps an unauthenticated flood at the
  // edge, and lib/auth/device.ts enforces the real budget of 10 live codes per
  // hashed IP.
  expression:
    '(starts_with(http.request.uri.path, "/movies/") or starts_with(http.request.uri.path, "/tv-shows/") or starts_with(http.request.uri.path, "/collection/") or starts_with(http.request.uri.path, "/api/media/") or starts_with(http.request.uri.path, "/api/collection/") or starts_with(http.request.uri.path, "/api/season-details") or starts_with(http.request.uri.path, "/api/device/start")) and not (starts_with(http.request.uri.path, "/movies/genre") or starts_with(http.request.uri.path, "/tv-shows/genre")) and not (starts_with(http.request.uri.path, "/movies/year") or starts_with(http.request.uri.path, "/tv-shows/year"))' +
    ` and ${PLAY_HOST_EXEMPT}`,
  // Free plan only allows `block` for rate limits (no managed_challenge).
  action: 'block',
  // Free plan caps period to 10s and only lets the expression match on Path /
  // Verified Bot — NOT query string or headers. That matters: Next.js App
  // Router <Link> prefetches detail pages (`/movies/[id]?_rsc=...`) as they
  // enter the viewport, and those hit the SAME path as real navigation, so we
  // cannot exclude them. Card/watch-history links now use prefetch={false}
  // (hover-only), which killed the on-load viewport storm — but nav + hover
  // prefetch + real page-views still stack up. 300 req/10s (~1800/min) sits well
  // above any real browse session while still blocking bulk scrapers that hammer
  // full HTML pages. Was 100/10s; a homepage of carousels tripped it on load.
  //
  // 120/10s since 2026-11-19, and the bucket now includes the Worker-billed JSON
  // (/api/media|collection|season-details) and /collection/. The carousel storm
  // that forced 300 was viewport prefetch, which is gone; one detail view is now
  // the document plus one or two API calls, so 120 is still ~40 detail pages in
  // 10 seconds. A single IP walking ids faster than that is a scrape.
  ratelimit: {
    characteristics: ['ip.src', 'cf.colo.id'],
    period: 10,
    requests_per_period: 120,
    mitigation_timeout: 10,
  },
}

// Machine paths skip the apex redirect, because a 301 is not a 2xx. The clients
// that poll the calendar feed are calendar fetchers, not browsers, and a
// subscription that was pasted without the `www.` would 301 forever. Some
// fetchers follow it, some quietly mark the calendar broken — and the supporter
// would have no way to tell which.
const MACHINE_HOST_EXEMPT = NOT_MACHINE_PATH

const REDIRECT_APEX_RULE = {
  description: `${TAG} 301 apex → www`,
  expression: `(http.host eq "${ZONE_NAME}") and ${MACHINE_HOST_EXEMPT}`,
  action: 'redirect',
  action_parameters: {
    from_value: {
      status_code: 301,
      target_url: {
        expression: `concat("https://www.${ZONE_NAME}", http.request.uri.path)`,
      },
      preserve_query_string: true,
    },
  },
}

// The public, cacheable page paths. `/watch-history` is intentionally excluded
// (personal + noindex). Keep in sync with next.config.mjs `headers()`.
const CACHEABLE_PATHS =
  '(http.request.uri.path eq "/") or (http.request.uri.path eq "/disclaimer") or (http.request.uri.path eq "/support") or (http.request.uri.path eq "/privacy") or (http.request.uri.path eq "/terms") or (http.request.uri.path eq "/people") or (http.request.uri.path eq "/collections") or (http.request.uri.path eq "/rss.xml") or (starts_with(http.request.uri.path, "/person/")) or (starts_with(http.request.uri.path, "/movies")) or (starts_with(http.request.uri.path, "/tv-shows"))'

// Only full-document navigations/crawls are cached — NOT React Server Component
// requests. App Router prefetch + client navigation send `RSC: 1`; those hit
// the same URL as a real page load but return an RSC payload, not HTML. If both
// shared a cache entry they'd collide (HTML served to an RSC fetch or vice
// versa). Bypassing cache for RSC requests keeps one clean HTML entry per path;
// RSC still renders on the Worker (cheap, and it's a fraction of traffic).
const NOT_RSC = '(not any(http.request.headers["rsc"][*] == "1"))'

// This zone's rules also run on what our Worker FETCHES, other people's hosts
// included. Without a host here, every `https://wsrv.nl/?url=…` matched the
// homepage's `/` with its query string ignored, so all of them shared one cache
// entry: from 2026-10-30 to 2026-12-27 each poster in a share card came back as
// whichever picture had been fetched first.
const OUR_HOSTS = `ends_with(http.host, "${ZONE_NAME}")`

const CACHEABLE_EXPR = `${OUR_HOSTS} and ${NOT_RSC} and (${CACHEABLE_PATHS})`

// LIVE. It was documented here as a known no-op — that was measured 2026-08-01,
// under OpenNext, and it was true then for a structural reason: Cache Rules
// govern what CF stores from an ORIGIN response, every one of these paths was
// served by the Worker, and Cloudflare does not edge-cache Worker-generated
// responses. No cf-cache-status header appeared on /movies/<id> or on the
// homepage. (VARY_STRIP_RULE below had already landed, so the absence was
// conclusive rather than ambiguous.)
//
// The static-export migration two days later changed the premise: these paths are
// plain assets now, matched before the Worker ever runs, so they are ordinary
// origin responses and the rule does what it always meant to. Re-measured
// 2026-08-06: `CF-Cache-Status: HIT` on `/`.
//
// That flips a consequence too. Repeat hits are now genuinely free — but a cached
// document also no longer notices that a deploy replaced the asset behind it, and
// nothing about the deploy invalidates the zone cache on its own. That is why the
// TTL below tracks the deploy interval and why scripts/cf-deploy.mjs purges after
// every deploy; without both, the edge silently pins the site to an old build.
const CACHE_RULE = {
  description: `${TAG} edge-cache public document pages, pin TTL + cache key`,
  expression: CACHEABLE_EXPR,
  action: 'set_cache_settings',
  action_parameters: {
    cache: true,
    // `override_origin` means THIS is the edge TTL — the `s-maxage` in
    // public/_headers does not set it (it only reaches caches that aren't this
    // zone). Held at the 6h scheduled-deploy interval in .github/workflows/
    // deploy.yml so a missed purge costs one cycle of staleness, not a day and a
    // half. Move the two together.
    edge_ttl: {
      mode: 'override_origin',
      default: 21600,
      status_code_ttl: [
        { status_code: 200, value: 21600 },
        { status_code_range: { from: 300, to: 399 }, value: 3600 },
        { status_code_range: { from: 400, to: 499 }, value: 60 },
        { status_code_range: { from: 500, to: 599 }, value: 0 },
      ],
    },
    browser_ttl: { mode: 'respect_origin' },
    cache_key: {
      ignore_query_strings_order: true,
      cache_deception_armor: true,
      custom_key: {
        query_string: { exclude: { all: true } },
      },
    },
    serve_stale: { disable_stale_while_updating: false },
    respect_strong_etags: false,
  },
}

// Next.js emits `Vary: rsc, next-router-state-tree, next-router-prefetch,
// next-router-segment-prefetch, next-url` on every App Router page. Cloudflare
// (free plan) treats any response with a Vary other than Accept-Encoding as
// UNCACHEABLE, so CACHE_RULE above never actually cached anything. Response
// header transform rules run before the response is written to cache (the same
// reason removing Set-Cookie makes a response cacheable), so stripping Vary here
// lets the edge cache the HTML. Scoped to the exact same document requests as
// CACHE_RULE — RSC requests keep their Vary and are never cached, so no HTML/RSC
// cache collision is possible. Needs Zone.Transform Rules: Edit — which is not
// what the redirect rule needs (that one wants Zone.Dynamic Redirect: Edit), so
// a token can hold one and 403 on the other.
const VARY_STRIP_RULE = {
  description: `${TAG} strip Vary on cacheable pages so CF will edge-cache them`,
  expression: CACHEABLE_EXPR,
  action: 'rewrite',
  action_parameters: {
    headers: {
      Vary: { operation: 'remove' },
    },
  },
}

// Each phase needs a DIFFERENT token permission, so a gap in one (e.g. Zone
// WAF: Edit missing) must not block the others — above all it must not block the
// edge-cache rule, which is the real defence against the 10ms Worker CPU limit.
// step() isolates each phase: logs ✓/✗, records the failure, and keeps going.
const failures = []
async function step(label, fn) {
  try {
    await fn()
    console.log(`✓ ${label}`)
    return true
  } catch (err) {
    console.warn(`✗ ${label}\n    ${err.message}`)
    failures.push(label)
    return false
  }
}

async function main() {
  // This script rewrites the LIVE zone. `--help` once ran the whole thing.
  const extra = process.argv.slice(2)
  if (extra.length)
    throw new Error(
      `takes no arguments (got ${extra.join(' ')}); nothing was sent. Running it applies the live WAF config.`
    )

  const zones = await cf(`/zones?name=${encodeURIComponent(ZONE_NAME)}`)
  if (!zones.length) throw new Error(`Zone not found: ${ZONE_NAME}`)
  const zoneId = zones[0].id
  console.log(`Zone: ${ZONE_NAME} (${zoneId})`)

  // Order matters: ALLOW_RULE skips the REST of this ruleset (`ruleset:
  // 'current'`) for verified bots and social scrapers, so it has to stay first —
  // everything below only ever sees traffic that isn't already trusted.
  //
  // WAF_PERMISSIVE=1 ships the allowlist and nothing that can challenge: no
  // user-agent challenge, no detail-page browser-token check, no rate limit, and
  // the junk-extension block stays because it only ever matches paths this site
  // does not serve. It exists for one situation — an external reviewer whose
  // client we cannot identify in advance has to be able to load the whole site,
  // and every remaining guess about which rule is in its way costs another
  // review cycle. Turn it on, get verified, run `pnpm waf:apply` without it.
  const permissive = process.env.WAF_PERMISSIVE === '1'
  if (permissive) {
    console.log(
      'WAF_PERMISSIVE=1 — challenge + rate-limit rules OFF for this run.'
    )
  }
  const customRules = permissive
    ? [BLOCK_RULE_FIRST, ALLOW_RULE]
    : [
        BLOCK_RULE_FIRST,
        ALLOW_RULE,
        BLOCK_RULE,
        BLOCK_FROZEN_UAS_RULE,
        CHALLENGE_DETAIL_SCRAPERS_RULE,
      ]
  // The free plan's ceiling for this phase. Cloudflare rejects the whole PUT
  // over it, so a sixth rule silently leaves the LIVE ruleset untouched — the
  // deploy stays green and the posture never changes. Fail here instead, where
  // the message names the actual problem.
  if (customRules.length > MAX_CUSTOM_RULES) {
    throw new Error(
      `${customRules.length} custom rules, but the plan allows ${MAX_CUSTOM_RULES} in http_request_firewall_custom. ` +
        'Merge two rules that share an action and a position rather than adding one.'
    )
  }
  const wafOk = await step(
    'Custom rules: allowlist + block-scrapers (needs Zone WAF: Edit)',
    async () => {
      const rs = await getOrCreatePhaseEntrypoint(
        zoneId,
        'http_request_firewall_custom'
      )
      await putRuleset(zoneId, rs, customRules, {
        position: 'top',
      })
    }
  )

  await step(
    `Redirect ${ZONE_NAME} → www (needs Zone Dynamic Redirect: Edit)`,
    async () => {
      const rs = await getOrCreatePhaseEntrypoint(
        zoneId,
        'http_request_dynamic_redirect'
      )
      await putRuleset(zoneId, rs, [REDIRECT_APEX_RULE], { position: 'top' })
    }
  )

  // --- The edge cache: the actual CPU fix. Needs BOTH of the next two. ---
  const cacheOk = await step(
    'Cache rule: edge-cache /, /disclaimer, /support, /privacy, /terms, /movies, /tv-shows (needs Zone Cache Rules: Edit)',
    async () => {
      const rs = await getOrCreatePhaseEntrypoint(
        zoneId,
        'http_request_cache_settings'
      )
      await putRuleset(zoneId, rs, [CACHE_RULE], { position: 'top' })
    }
  )
  const varyOk = await step(
    'Vary-strip: lets CF actually cache the HTML (needs Zone Transform Rules: Edit)',
    async () => {
      const rs = await getOrCreatePhaseEntrypoint(
        zoneId,
        'http_response_headers_transform'
      )
      await putRuleset(zoneId, rs, [VARY_STRIP_RULE], { position: 'top' })
    }
  )

  // Tiered Cache (free on all plans). Upper-tier colos absorb edge misses before
  // they reach the origin Worker, so cold renders collapse from ~300 edge
  // locations to a handful of tiers. Idempotent.
  await step('Tiered Cache on (needs Zone Settings: Edit)', async () => {
    await cf(`/zones/${zoneId}/argo/tiered_caching`, {
      method: 'PATCH',
      body: JSON.stringify({ value: 'on' }),
    })
  })

  // Early Hints off. It only re-serves `Link: rel=preload/preconnect` headers it
  // previously saw on an origin response, and nothing here ever sends one:
  // `public/_headers` defines none, and a static asset response carries none
  // either. So the feature can never emit a hint — but its cache-fill requests
  // still run, and they time out: a 2026-08-03 audit found ~23,000 of the zone's
  // ~23,300 daily 504s were internal, `requestSource: earlyHintsCache`, UA
  // "nginx-ssl early hints", `originResponseStatus: 0`. No eyeball ever saw one
  // (eyeball 5xx over the same 23h: zero), but they made the dashboard read as a
  // 25%-failure site and buried the real signal.
  //
  // This is NOT the prefetch that matters here: `Speculation-Rules` on every
  // response comes from Speed Brain, a separate setting that stays on. Turn this
  // back on if we ever start emitting real preload headers.
  await step('Early Hints off (needs Zone Settings: Edit)', async () => {
    await cf(`/zones/${zoneId}/settings/early_hints`, {
      method: 'PATCH',
      body: JSON.stringify({ value: 'off' }),
    })
  })

  // Hotlink Protection off. It answers 403 to any image request whose Referer
  // is another site, and the home/hub `og:image` is our own
  // /opengraph-image.png: measured 2026-11-13, a Referer of google.com got 403.
  // So Google Images, Pinterest and any page embedding a share card showed a
  // broken image. It protects bandwidth, which costs nothing on Cloudflare;
  // the scrapers worth stopping are handled by the WAF rules above.
  await step('Hotlink Protection off (needs Zone Settings: Edit)', async () => {
    await cf(`/zones/${zoneId}/settings/hotlink_protection`, {
      method: 'PATCH',
      body: JSON.stringify({ value: 'off' }),
    })
  })

  // Challenge Passage: how long a solved challenge (cf_clearance) lasts. One day
  // so a real visitor answers it once per day of browsing, not every 30 minutes
  // (the default). It does not help a scraper: a challenge is served by
  // Cloudflare and costs no invocation, and what a solved one buys a fleet is
  // the same either way. See scripts/lib/challenge.mjs.
  await step(
    'Challenge Passage 1 day (needs Zone Settings: Edit)',
    async () => {
      await cf(`/zones/${zoneId}/settings/challenge_ttl`, {
        method: 'PATCH',
        body: JSON.stringify({ value: 86400 }),
      })
    }
  )

  // TLS hardening. All three are free-plan zone settings and idempotent.
  //
  // min_tls_version 1.2 — the zone shipped on the CF default of 1.0, which
  //   keeps TLS 1.0/1.1 handshakes alive for a site that has zero legacy
  //   clients (it is a 2026 React app). Nothing we serve needs them.
  // ssl 'strict' — Full, not Full (Strict), was in effect. The origin here is
  //   the Worker itself on a Custom Domain, so strict cannot break the origin
  //   leg; it just stops CF from ever accepting an unvalidated origin cert.
  // HSTS — was off entirely. 6 months + includeSubDomains, deliberately WITHOUT
  //   preload: max_age is the part browsers latch onto and cannot be revoked
  //   server-side, and preload is the part that is genuinely hard to undo, so
  //   it stays off until the policy has run clean for a while. nosniff is on
  //   here too; it duplicates the X-Content-Type-Options in next.config.mjs but
  //   also covers responses the Worker never renders (challenges, error pages).
  await step(
    'TLS: min 1.2, Full (Strict), HSTS 6mo (needs Zone Settings: Edit)',
    async () => {
      const tlsSettings = [
        ['min_tls_version', '1.2'],
        ['ssl', 'strict'],
        [
          'security_header',
          {
            strict_transport_security: {
              enabled: true,
              max_age: 15552000,
              include_subdomains: true,
              preload: false,
              nosniff: true,
            },
          },
        ],
      ]
      for (const [id, value] of tlsSettings) {
        await cf(`/zones/${zoneId}/settings/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ value }),
        })
      }
    }
  )

  // Free plan allows only 1 rate-limit rule. We replace any existing rule
  // (e.g. the default "Leaked credential check") since Reely has no auth.
  await step(
    'Rate limit: scraper paths and /api/device/start (needs Zone WAF: Edit)',
    async () => {
      const rs = await getOrCreatePhaseEntrypoint(zoneId, 'http_ratelimit')
      await putRuleset(zoneId, rs, permissive ? [] : [RATELIMIT_RULE], {
        replaceAll: true,
      })
    }
  )

  // Free-plan Bot Fight Mode is intentionally OFF — it runs before the WAF
  // phases so ALLOW_RULE can't exempt Googlebot/GSC, and left on it serves the
  // "Just a moment..." challenge that breaks sitemap fetching + indexing.
  //
  // JavaScript Detections goes off with it, and for a plainer reason: nothing
  // here reads what it produces. It injects /cdn-cgi/challenge-platform/scripts/
  // jsd/main.js into every HTML response to compute a bot SCORE — and every rule
  // in this file classifies on user-agent strings and `cf.client.bot` instead
  // (BLOCK_RULE, CHALLENGE_DETAIL_SCRAPERS_RULE), while the score itself is a
  // paid Bot Management feature we don't have. So it was a script every real
  // visitor executed to feed a signal no rule consults.
  //
  // It is not free: measured 2026-08-06 on mobile prod, jsd/main.js is a 360ms
  // long task on /disclaimer — a page that is otherwise static text and whose
  // TOTAL blocking time is ~1,020ms — and 434ms on the homepage, the second
  // largest long task there. Nothing defensive is lost: the UA rules, the
  // managed challenges, the rate limit and AI-bot blocking are all independent
  // of it.
  // `is_robots_txt_managed` goes off in the same call. Cloudflare turns it on by
  // default and it does not merge with ours — the edge SERVES ITS OWN
  // /robots.txt in place of the exported one, so app/robots.ts might as well not
  // exist. Measured 2026-08-08 on prod: our file has 1 `Sitemap:` line and the
  // AhrefsBot/SemrushBot blocks, the live one had 0 of either. Nothing was
  // blocked (CF's version allows search engines) but losing `Sitemap:` costs
  // sitemap auto-discovery, which is the whole reason robots.txt is served.
  //
  // `ai_bots_protection: 'block'` is NOT this setting and stays on: that is edge
  // enforcement against AI crawlers, robots.txt is only advisory. This PUT is a
  // partial merge — unlisted fields keep their values — so it does not disturb
  // it (proven by this very step, which has only ever sent the two booleans
  // below and left `ai_bots_protection` reading 'block').
  //
  // The one thing CF's file did that ours did not was disallow AI *training*
  // crawlers; those user-agents moved into app/robots.ts so nothing is lost.
  await step(
    'Bot Fight Mode + JS Detections + managed robots.txt off (needs Zone Bot Management: Edit)',
    async () => {
      await cf(`/zones/${zoneId}/bot_management`, {
        method: 'PUT',
        body: JSON.stringify({
          fight_mode: false,
          enable_js: false,
          is_robots_txt_managed: false,
        }),
      })
    }
  )

  // Cloudflare Web Analytics auto-install OFF.
  //
  // Enabled on this zone 2026-03-21 and forgotten. `auto_install` injects
  // <script src="static.cloudflareinsights.com/beacon.min.js"> into every HTML
  // response at the edge, and that beacon POSTs to /cdn-cgi/rum — a path this
  // static export has nothing to answer, so `not_found_handling: "none"` sends
  // it to the Worker for a 405. Measured 2026-08-31: 1,042 invocations/day
  // spent on a 405 for a product we do not read. PostHog is the analytics
  // source (lib/analytics.ts) and it already reports web vitals.
  //
  // The site record and its history are kept — only the injection stops.
  //
  // There is no "Web Analytics" token permission: Cloudflare gates the RUM
  // site_info WRITE behind Account Settings · Edit, and the read behind Account
  // Settings · Read (which this token has — that is why the list call succeeds
  // and only the PUT 403s). Account Settings · Edit is account-wide write and
  // not worth putting in a CI secret to save ~1% of the invocation cap, so this
  // step is expected to stay ✗ and stays soft. Flip it once by hand instead:
  // Analytics & Logs → Web Analytics → reely.space → Manage site → "Add
  // JavaScript snippet automatically" off. Once off, this step turns into an
  // assertion that it stayed off.
  const accountId = zones[0].account?.id
  await step(
    'Web Analytics auto-install off (needs Account Settings: Edit — see comment)',
    async () => {
      if (!accountId) throw new Error('no account id on the zone record')
      const sites = await cf(`/accounts/${accountId}/rum/site_info/list`)
      const site = (sites || []).find((s) => s.ruleset?.zone_tag === zoneId)
      if (!site) return
      // Two different fields can hold the "off" state, and the dashboard sets
      // the second one. Disabling RUM in the UI clears `ruleset.enabled` and
      // leaves `auto_install: true` — inert, because a disabled ruleset injects
      // nothing (verified 2026-08-31: zero cloudflareinsights/cdn-cgi/rum refs
      // in the served HTML of `/`, a prerendered page and a tail page). Only
      // the API PUT below flips `auto_install` itself. Check both, or this step
      // reports ✗ forever against a beacon that is already gone.
      if (site.auto_install === false || site.ruleset?.enabled === false) return
      await cf(`/accounts/${accountId}/rum/site_info/${site.site_tag}`, {
        method: 'PUT',
        body: JSON.stringify({ zone_tag: zoneId, auto_install: false }),
      })
    }
  )

  // Green ONLY if edge caching is live (cache rule + Vary-strip both applied).
  // Secondary rules (WAF, rate limit, redirect, bot mode) can be skipped without
  // failing the run — they don't affect the CPU limit.
  console.log('')
  if (failures.length) {
    console.warn(
      `Skipped ${failures.length} of the above (missing token perms) — see ✗ lines.\n`
    )
  }
  // The WAF ruleset used to be a soft failure, on the reasoning that only the
  // edge-cache rule defends the CPU budget. Since 2026-09-01 the binding
  // free-plan constraint is INVOCATIONS, and this ruleset is what refuses the
  // crawlers spending them — a green deploy over a ruleset that never applied is
  // exactly how ~26,000 Yandex requests a day survived a commit that blocked
  // them. It fails the run now, after every other step has had its turn.
  if (!wafOk) {
    console.error(
      'FAILED: custom WAF rules NOT applied — see the ✗ line above.'
    )
    process.exit(1)
  }
  if (!(cacheOk && varyOk)) {
    console.error(
      'FAILED: edge cache NOT applied — the cache rule and/or Vary-strip above failed.'
    )
    console.error(
      'Add BOTH to the token for reely.space: Zone · Cache Rules · Edit AND Zone · Transform Rules · Edit.'
    )
    process.exit(1)
  }
  console.log('✓ Edge cache rules APPLIED (cache rule + Vary-strip).')
  // "Applied" is not "working". Audited 2026-07-30: the Vary strip is confirmed
  // live (no Vary on /, /movies/:id, /tv-shows, /disclaimer) yet those responses
  // still carry NO cf-cache-status header at all, from two different colos. On a
  // Workers Custom Domain the Worker *is* the origin and runs ahead of the zone
  // cache, so the cache_settings phase never gets to store the HTML — static
  // assets under /_next/static DO show cf-cache-status: HIT, document routes
  // never do. Keep the rules (they cost nothing and become live if CF changes
  // this), but the real HTML caching is OpenNext's regional + KV incremental
  // cache, not the CDN. Do not treat this ✓ as proof of an edge HIT.
  console.log(
    '  Verify for real: curl -sI https://www.reely.space/movies/278 | grep -i cf-cache-status'
  )
}

main().catch((err) => {
  console.error('\nFAILED:', err.message)
  process.exit(1)
})
