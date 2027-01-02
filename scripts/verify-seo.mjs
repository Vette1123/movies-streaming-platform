import { canonicalOrigin, siteHeaders } from './lib/site-headers.mjs'
import { mixedBuilds, sitemapFacts } from './lib/sitemap-mix.mjs'
// Checks the deployed pages for the things an SEO crawl reports on, none of
// which any build step can catch.
//
// The one that prompted this: the fallback shells set `noindex, nofollow` so
// their own bare URLs stay out of the index, and cloudflare/worker.js serves
// that same HTML as the real /movies/<id> for every id outside the prerendered
// set — so the whole tail of the site was asking Google not to index it, and
// nothing anywhere would have told us. The shells carry no such tag now; they
// are noindex by header (public/_headers), which stays with the URL.
//
// Run: pnpm seo:verify              (against production)
//      pnpm seo:verify http://localhost:3000
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()
const ORIGIN = process.argv[2] || 'https://reely.space'

const results = []
const check = (name, pass, detail) => {
  results.push({ name, pass, detail })
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`
  )
}

const get = async (path) => {
  const res = await fetch(path.startsWith('http') ? path : `${ORIGIN}${path}`, {
    headers: siteHeaders(),
  })
  return { status: res.status, headers: res.headers, html: await res.text() }
}

const first = (html, re) => re.exec(html)?.[1] ?? null
const robotsOf = (html) => first(html, /<meta name="robots" content="([^"]*)"/i)
const descOf = (html) =>
  first(html, /<meta name="description" content="([^"]*)"/i) ?? ''
// Bing's window. It reported 53 pages "too short" at 110 (one-line TMDB
// overviews), then 95 more at 2026-10-09 against a floor of 150 — genre and
// year hubs, the legal pages, person pages. See lib/seo-description.ts.
const MIN_DESCRIPTION = 150
const MAX_DESCRIPTION = 160
// Bing's "Title too long" (High severity) — lib/seo-title.ts TITLE_MAX.
const MAX_TITLE = 70
/** The text a crawler reads, not the bytes: `&amp;` is one character. */
const decode = (text) =>
  text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
const titleOf = (html) => decode(first(html, /<title>([^<]*)<\/title>/i) ?? '')
const canonicalOf = (html) =>
  first(html, /<link rel="canonical" href="([^"]*)"/i)
const h1sOf = (html) =>
  [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, '').trim()
  )

// ---- sitemap ---------------------------------------------------------------
// /sitemap.xml is a <sitemapindex>; the pages are in its children. Every file
// is checked for well-formedness, the index included.
const { html: indexXml } = await get('/sitemap.xml')
// The index names the live domain whatever serves it. Read the files of the site
// under test: a localhost run used to check the live ones, and passed.
const childUrls = [...indexXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
  (m) => new URL(m[1]).pathname
)
const readChildren = (query = '') =>
  /<sitemapindex[\s>]/.test(indexXml)
    ? Promise.all(childUrls.map(async (u) => (await get(u + query)).html))
    : [indexXml]
let childXml = await readChildren()
let facts = sitemapFacts(childXml)
if (mixedBuilds(facts)) {
  // A query string is a new cache key, so this reads the deployed files. A real
  // fault is in those too and still fails below.
  console.log(
    `sitemap: the edge served files from two builds (${facts.undated} undated, ${facts.dupes} duplicates); reading them again past the cache`
  )
  childXml = await readChildren(`?verify=${Date.now()}`)
  facts = sitemapFacts(childXml)
}
check(
  'sitemap index lists its section files',
  childXml.length >= 3,
  `${childXml.length} files`
)
const xml = [indexXml, ...childXml].join('\n')
const { locs } = facts
const MAX_PER_FILE = 50_000
const biggest = Math.max(
  ...childXml.map((part) => (part.match(/<url>/g) ?? []).length)
)
check(
  'every sitemap file is under 50,000 URLs',
  biggest < MAX_PER_FILE,
  `largest has ${biggest}`
)
const count = (prefix) =>
  locs.filter((u) => new URL(u).pathname.startsWith(prefix)).length

console.log(
  `sitemap: ${locs.length} urls — movies ${count('/movies/')}, tv ${count('/tv-shows/')}, collections ${count('/collection/')}\n`
)
// One bare `&` ends the file for a parser: Bing kept 242 of 15,200 URLs.
const bareAmps = xml.match(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[\da-f]+;)/gi)
check(
  'sitemap is well-formed XML',
  !bareAmps,
  `${bareAmps?.length ?? 0} bare ampersands`
)
check(
  'sitemap lists movie detail pages',
  count('/movies/') > 300,
  `${count('/movies/')} urls`
)
check(
  'sitemap lists tv detail pages',
  count('/tv-shows/') > 200,
  `${count('/tv-shows/')} urls`
)
check(
  'sitemap lists collection pages',
  count('/collection/') > 0,
  `${count('/collection/')} urls`
)
// Without a date Google had no sign the title pages had changed, and kept
// ranking copies two weeks old (2026-12-22). Both days are typed by hand
// (lib/sitemap-ledger.ts), so series share one and the rest share one; a build
// time here is the bug.
check(
  'sitemap dates every title, person and franchise page, one day per kind',
  facts.titles > 0 &&
    facts.undated === 0 &&
    facts.seriesDays.length === 1 &&
    facts.otherDays.length === 1,
  `${facts.titles} pages, ${facts.undated} undated, series: ${facts.seriesDays.slice(0, 3).join(', ')}, others: ${facts.otherDays.slice(0, 3).join(', ')}`
)
check('no duplicate sitemap entries', facts.dupes === 0, `${facts.dupes} dupes`)

// ---- indexable pages -------------------------------------------------------
// A sample across every shape, plus a tail id the build does not prerender.
/** A tail page below this is a template with a title in it, not a page. */
const MIN_FALLBACK_BODY = 500

const TAIL_ID = '/movies/9340' // The Goonies — outside the prerendered set
const TAIL_SERIES = '/tv-shows/951' // The Archie Show (1968): outside it too
const INDEXABLE = [
  '/',
  '/movies',
  '/tv-shows',
  '/movies/genre/action',
  '/tv-shows/genre/action-and-adventure',
  '/movies/550',
  TAIL_ID,
  ...locs.slice(0, 6).map((u) => new URL(u).pathname),
]

for (const path of new Set(INDEXABLE)) {
  const { status, html } = await get(path)
  const robots = robotsOf(html) ?? ''
  const canonical = canonicalOf(html)
  const h1s = h1sOf(html)
  const description = decode(descOf(html))
  const wantCanonical = `${canonicalOrigin(ORIGIN)}${path === '/' ? '' : path}`
  // React moves a boundary over 12.8KB into a hidden div, so an <h1> inside one
  // is invisible to anything that runs no JavaScript and paints late for
  // everyone else. Text-only checks above cannot see the difference.
  const outlinedAt = html.indexOf('<div hidden id="S:')
  const h1At = html.search(/<h1[\s>]/)
  check(
    `h1 in shell ${path}`,
    outlinedAt === -1 || h1At < outlinedAt,
    `h1 at ${h1At}, first outlined boundary at ${outlinedAt}`
  )
  const ok =
    status === 200 &&
    !/noindex/i.test(robots) &&
    h1s.length >= 1 &&
    description.length >= MIN_DESCRIPTION &&
    canonical === wantCanonical
  check(
    `indexable  ${path}`,
    ok,
    `${status} robots="${robots}" h1=${h1s.length} desc=${description.length} canonical=${canonical === wantCanonical ? 'self' : canonical}`
  )
}

// ---- snippet lengths -------------------------------------------------------
// Every page template that writes its own description, once each. Detail and
// tail pages are covered by INDEXABLE above; these are the hand-written ones
// that drifted out of the window without anything noticing.
const SNIPPET_PAGES = [
  ...INDEXABLE,
  '/tv-shows/genre/kids',
  '/movies/genre/war',
  '/movies/year/2020',
  '/tv-shows/year/2020',
  '/people',
  '/collections',
  '/start',
  '/mood',
  '/reels',
  '/match-night',
  '/watch-together',
  '/tv',
  '/support',
  '/disclaimer',
  '/privacy',
  '/terms',
  '/dmca',
  ...locs
    .map((u) => new URL(u).pathname)
    .filter((p) => p.startsWith('/person/'))
    .slice(0, 3),
]

for (const path of new Set(SNIPPET_PAGES)) {
  const { status, html } = await get(path)
  const description = decode(descOf(html))
  const title = titleOf(html)
  check(
    `snippet    ${path}`,
    status === 200 &&
      description.length >= MIN_DESCRIPTION &&
      description.length <= MAX_DESCRIPTION &&
      title.length <= MAX_TITLE,
    `desc=${description.length} (${MIN_DESCRIPTION}-${MAX_DESCRIPTION}) title=${title.length} (<=${MAX_TITLE})`
  )
  // Screen-reader half of a healthy page: an empty aria-label OVERRIDES the
  // element's own content, so the control is left with no name at all. /start
  // shipped twelve of them (series tiles built from `item.name` after the DTO
  // renamed it to `title`) and every other built page was clean.
  const emptyLabels = (html.match(/aria-label=""/g) ?? []).length
  check(
    `named      ${path}`,
    emptyLabels === 0,
    `${emptyLabels} empty aria-label`
  )
}

// ---- pictures a crawler may fetch ------------------------------------------
// wsrv.nl's robots.txt bars every crawler, and Google reads og:image and the
// <img> src, so a poster there never reached Google Images: 0 impressions from
// 2026-11-01 to 12-27. Browsers still load wsrv, from the srcset.
for (const path of [
  '/',
  '/movies/550',
  TAIL_ID,
  '/person/287',
  '/movies/genre/action',
  '/lists',
]) {
  const { status, html } = await get(path)
  const barred = [
    ...html.matchAll(/<img\b[^>]*?\ssrc="(https:\/\/wsrv\.nl\/[^"]*)"/g),
    ...html.matchAll(
      /<meta (?:property|name)="(?:og|twitter):image" content="(https:\/\/wsrv\.nl\/[^"]*)"/g
    ),
  ].map((m) => m[1])
  check(
    `crawlers may fetch every picture  ${path}`,
    status === 200 && barred.length === 0,
    `${status}, ${barred.length} on wsrv.nl${barred.length ? `: ${barred[0]}` : ''}`
  )
}

// A list's or a profile's share card: composed on request, sent from our host.
{
  const cardOf = (posters) =>
    new URLSearchParams({ t: 'Share card check', s: 'seo:verify', p: posters })
  const posters = [
    '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg',
    '/1XS1oqL89opfnbLl8WnZY1O1uJx.jpg',
  ]
  const [svg, ...cards] = await Promise.all([
    fetch(`${ORIGIN}/api/og/card?${cardOf(posters.join(','))}`, {
      headers: siteHeaders(),
    }).then((res) => res.text()),
    ...posters.map(async (poster) => {
      const res = await fetch(`${ORIGIN}/api/og/card.jpg?${cardOf(poster)}`, {
        headers: siteHeaders(),
        redirect: 'manual',
      })
      const type = res.headers.get('content-type') ?? ''
      const bytes = Buffer.from(await res.arrayBuffer())
      return {
        ok: res.status === 200 && type === 'image/jpeg',
        type,
        res,
        bytes,
      }
    }),
  ])
  check(
    'a share card is a picture on our own host',
    cards.every(({ ok, bytes }) => ok && bytes.length > 5000),
    cards
      .map(
        ({ res, type, bytes }) => `${res.status} ${type} ${bytes.length} bytes`
      )
      .join(', ')
  )
  // A 200 hid it for two months: the zone cache handed every fetch to wsrv the
  // same picture, so a card's wallpaper and posters were one image.
  const drawn = [...svg.matchAll(/xlink:href="data:[^,]+,([^"]+)"/g)]
  const distinct = new Set(drawn.map((m) => m[1])).size
  check(
    'every picture in a share card is its own',
    distinct === 3 && !cards[0].bytes.equals(cards[1].bytes),
    `${distinct} different of 3 in one card`
  )
}

// ---- moved titles ----------------------------------------------------------
{
  const res = await fetch(`${ORIGIN}/movies/1823449`, {
    headers: siteHeaders(),
  })
  check(
    'a title TMDB re-filed goes to its new page',
    res.status === 200 && new URL(res.url).pathname === '/tv-shows/343955',
    `${res.status} ${res.url}`
  )
}

// The tail page is the whole point of the exercise — call it out separately.
{
  const { html } = await get(TAIL_ID)
  check(
    'tail page is served from the shell (worker path)',
    html.includes('data-fallback-seo'),
    'no data-fallback-seo marker — pick a different TAIL_ID, this one got prerendered'
  )
  // The block exists FOR the crawler that runs no JS. Its heading shipped
  // inside `<div hidden>` — display:none, which a crawler reads as absent —
  // and Bing duly reported tail pages under "The <h1> tag is missing". Clipped
  // is fine; hidden is not.
  const block = /<article[^>]*data-fallback-seo[^>]*>/i.exec(html)?.[0] ?? ''
  check(
    'fallback SEO block is clipped, not display:none',
    block !== '' && !/\shidden(\s|=|>)/i.test(block),
    block || 'no block found'
  )

  // …and it says something. A heading and a 158-character description over a
  // nav and a footer identical on ~13,900 other tail URLs is what Google filed
  // as Soft 404 and "Duplicate without user-selected canonical". The body is
  // built by lib/seo-facts.ts; this is the check that it is still there.
  const body =
    /<article[^>]*data-fallback-seo[^>]*>([\s\S]*?)<\/article>/i.exec(
      html
    )?.[1] ?? ''
  const visible = body
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  check(
    'fallback carries a real body, not just a heading',
    visible.length >= MIN_FALLBACK_BODY && /<dl>/i.test(body),
    `${visible.length} chars, facts=${/<dl>/i.test(body)}`
  )
  // The words of the first screen are in the HTML, not drawn by React: grey bars
  // until hydration were a 3.3 s wait on a phone (2026-12-30).
  const slot = (name) =>
    new RegExp(`data-shell-text="${name}"[^>]*>([\\s\\S]*?)</(?:h1|p|div)>`)
      .exec(html)?.[1]
      .replace(/<[^>]+>/g, '') ?? ''
  const first = Object.fromEntries(
    ['title', 'facts', 'overview'].map((name) => [name, slot(name).trim()])
  )
  check(
    'fallback prints the title, facts and synopsis before any script runs',
    Object.values(first).every(Boolean),
    JSON.stringify(first).slice(0, 160)
  )
  check(
    'fallback has one <h1>',
    html.split('<h1').length === 2,
    `${html.split('<h1').length - 1} found`
  )
  // Its title promises a cast, the most searched thing about a title.
  check(
    'fallback names the cast, in the body and the JSON-LD',
    /<h2>Cast of [^<]+<\/h2><ul><li>/i.test(body) && html.includes('"actor":['),
    'no "Cast of" list or no actor node'
  )
}

// ---- a series page carries its episodes ------------------------------------
//
// robots.txt keeps crawlers off /api/season-details and the WAF gates it, so
// until 2026-12-28 Google rendered no episodes and search visitors got "Try
// again". The opening season now travels in the page (lib/inline-payload.ts).
for (const [kind, path] of [
  ['prerendered', '/tv-shows/1399'],
  ['tail', TAIL_SERIES],
]) {
  const res = await fetch(`${ORIGIN}${path}`, {
    headers: { ...siteHeaders(), referer: 'https://www.bing.com/' },
  })
  const html = await res.text()
  // A script of its own on a tail page, React's stream on a prerendered one:
  // count the episodes after the key, whichever quoting surrounds them.
  const key = html.indexOf(`/api/season-details/${path.split('/').pop()}/1`)
  const episodes = key < 0 ? 0 : html.slice(key).split('still_path').length - 1
  check(
    `a ${kind} series page carries its episodes`,
    episodes >= 10 && html.includes('data-fallback-seo') === (kind === 'tail'),
    `${path}: ${res.status}, ${episodes} episodes in the page`
  )
  // TMDB's Freebase ids look like paths, and Google crawled them as pages of
  // ours until 2026-12-29 (services/series.ts).
  check(
    `a ${kind} series page carries no Freebase id`,
    res.ok && !html.includes('freebase'),
    `${path}: ${res.status}`
  )
  // The tail pages named TMDB alone until 2026-12-29 (services/media-summary.ts).
  check(
    `a ${kind} series page names its IMDb entry in JSON-LD`,
    /"sameAs":\[[^\]]*imdb\.com\/title\/tt\d+/.test(html),
    `${path}: ${res.status}`
  )

  // Bing runs our scripts on about 1% of the pages it fetches (2026-12-29), and
  // the check above counts episodes inside one. Read the page as Bing does.
  const bing = await fetch(`${ORIGIN}${path}`, {
    headers: {
      ...siteHeaders(),
      'User-Agent': 'Mozilla/5.0 (compatible; bingbot/2.0)',
    },
  })
  const text = (await bing.text())
    .replace(/<script\b[\s\S]*?<\/script>/g, '')
    .replace(/<!--.*?-->/g, '')
  const named = text.match(/<li>Episode \d+[:,]/g)?.length ?? 0
  check(
    `a ${kind} series page names its episodes without scripts`,
    named >= 10,
    `${path}: ${bing.status}, ${named} episodes in the text`
  )
}

// ---- the sitemap covers what the site LINKS to -----------------------------
//
// Every detail page ends in similar/recommended rails pointing at ids outside
// the prerendered set. Those anchors are in the HTML, so a crawler walks
// straight off the prerendered set — and Bing reported three of the pages it
// landed on as missing from the sitemap, one of them as never submitted to
// IndexNow. lib/sitemap-sections.ts advertises them now (buildLinkedMediaIds); this is
// the check that says so.
//
// The hubs too: person, franchise, genre and year pages linked 3,638 titles
// no sitemap listed on 2026-11-17 (Bing: "important pages missing in
// sitemaps"). scripts/sitemap-linked.mjs adds them after the build.
{
  const paths = new Set(locs.map((u) => new URL(u).pathname))
  for (const page of [
    '/movies/550',
    '/person/287',
    '/collection/10',
    '/movies/genre/drama',
    `/tv-shows/year/${new Date().getFullYear()}`,
  ]) {
    const { html } = await get(page)
    const linked = [
      ...new Set(
        [...html.matchAll(/href="(\/(?:movies|tv-shows)\/\d+)"/g)].map(
          (m) => m[1]
        )
      ),
    ]
    const missing = linked.filter((p) => !paths.has(p))
    check(
      `sitemap lists every title ${page} links to`,
      linked.length > 0 && missing.length === 0,
      `${linked.length} linked, ${missing.length} missing${missing.length ? `: ${missing.slice(0, 5).join(', ')}` : ''}`
    )
  }
}

// ---- franchise pages name their films ---------------------------------------
// The names were only in poster alt text; 25 of 56 of these pages were crawled
// and not indexed (2026-12-22). One prerendered page and one tail page.
for (const page of ['/collection/10', '/collection/97445']) {
  const { status, html } = await get(page)
  const text = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
  const films = new Set(html.match(/\/movies\/\d+/g) ?? []).size
  const years = (text.match(/\b(?:19|20)\d\d\b/g) ?? []).length
  check(
    `franchise page names its films in text  ${page}`,
    status === 200 && /spans \d+ movies? /.test(text) && years >= films,
    `${status}, ${films} films, ${years} years in the text`
  )
}

// ---- pages that must NOT be indexed ----------------------------------------
//
// The four shells are noindex by HEADER, not by a meta tag. The tag used to be
// in their HTML, and their HTML is what the Worker serves as the real
// /movies/<id> — the Worker strips it, but React puts it back on hydration and
// Googlebot renders JS, which is how 9,274 real pages were filed under
// "Excluded by 'noindex' tag". So this asserts the OPPOSITE of what it used
// to for those paths: the header says noindex, and the body must not.
for (const path of [
  '/media-fallback',
  '/collection-fallback',
  '/list-fallback',
  '/profile-fallback',
]) {
  const { headers, html } = await get(path)
  const header = headers.get('x-robots-tag') ?? ''
  const meta = robotsOf(html) ?? ''
  check(
    `noindex by header, not by meta  ${path}`,
    /noindex/i.test(header) && !/noindex/i.test(meta),
    `X-Robots-Tag="${header}" meta="${meta}"`
  )
}

// The one page that is noindex in its own right — it is nobody's shell.
{
  const { html } = await get('/watch-history')
  const robots = robotsOf(html) ?? ''
  check(
    'noindex  /watch-history',
    /noindex/i.test(robots),
    `robots="${robots}"`
  )
}

// Google reads the first 2 MB of a page and drops the rest, links included.
// /people had grown to 2,960 KB by 2026-12-23, one portrait at a time.
const READ_LIMIT_KB = 2048
for (const path of [
  '/',
  '/people',
  '/collections',
  '/movies',
  '/tv-shows',
  '/movies/country/india',
  '/tv-shows/country/thailand',
]) {
  const { status, html } = await get(path)
  const kb = Math.round(Buffer.byteLength(html) / 1024)
  check(
    `fits in the 2 MB Google reads  ${path}`,
    status === 200 && kb < READ_LIMIT_KB,
    `${status}, ${kb} KB`
  )
}

// The 404 needs an h1 too: it is a real page a crawler renders, and a document
// whose top heading is an h2 has no title for a screen reader either.
{
  const { status, html } = await get('/definitely-not-a-real-page')
  check(
    '404 returns 404 with an h1',
    status === 404 && h1sOf(html).length >= 1,
    `${status}, h1=${h1sOf(html).length}`
  )
}

// ---- robots.txt ------------------------------------------------------------
//
// These fail while Cloudflare's managed robots.txt is enabled on the zone: it
// is injected at the edge and REPLACES the exported /robots.txt outright, so
// app/robots.ts might as well not exist. Its own rules allow search engines, so
// nothing is blocked — but the `Sitemap:` line goes with it, and that is a
// primary way Google discovers a sitemap without a Search Console submission.
// Turn it off under AI Crawl Control in the dashboard, or accept the loss and
// keep the sitemap submitted in Search Console.
{
  const { html: txt } = await get('/robots.txt')
  const managed = /Cloudflare Managed [Cc]ontent|Content-Signal:/.test(txt)
  const hint = managed
    ? 'Cloudflare managed robots.txt is overriding app/robots.ts'
    : 'served from app/robots.ts'
  for (const path of ['/media-fallback', '/collection-fallback']) {
    check(
      `robots.txt disallows ${path}`,
      txt.includes(`Disallow: ${path}`),
      hint
    )
  }
  check('robots.txt points at the sitemap', /Sitemap:\s*\S+/i.test(txt), hint)
}

const failed = results.filter((r) => !r.pass)
console.log(
  `\n${results.length - failed.length}/${results.length} passed on ${ORIGIN}`
)
if (failed.length) {
  console.log(
    'FAILURES:\n' + failed.map((f) => `  - ${f.name} (${f.detail})`).join('\n')
  )
  process.exit(1)
}
