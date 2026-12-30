// Eyeball 4xx classification for cf-health.mjs, kept apart so a test can
// import it (cf-health.mjs runs its checks at import time).

import { relayHostBucket } from './relay-4xx.mjs'

/**
 * Eyeball 4xx, bucketed. Every bucket here has been traced to a benign cause;
 * they are printed so a NEW one stands out instead of hiding in the tail.
 */
export const BUCKETS = [
  [
    'bot: blocked scrapers (/sw.js is HeadlessChrome, working as designed)',
    /^\/sw\.js$/,
  ],
  ['bot: PHP/WordPress probes', /wp-|\.php$|\.env|\/admin/i],
  // Credential scanners walking a wordlist of places a careless deploy leaves
  // secrets: `/opt/aws_credentials.json`, `/config/mailer/smtp_password.txt`,
  // `/src/aws.json`, `/token_sqs.txt`. 1,551 of these in 24h on 2026-09-19, and
  // they were the entire unclassified column.
  //
  // A 404 is the correct and complete answer — this repo is public, ships no
  // secrets as assets, and Workers Static Assets can only serve what is in
  // `out/`. They are bucketed so the column they were drowning stays readable,
  // NOT because they are worth acting on. If this bucket ever pairs with a 200,
  // that is the incident; the count alone is weather.
  [
    'bot: credential/secret scanner (404, nothing to find)',
    /(credential|password|secret|api[_-]?key|token|smtp|mailgun|sendgrid|ses_|stripe|s3|aws|fauna|\.pem$|\.key$|id_rsa|\.git\/|\.aws\/|\.ssh\/)/i,
  ],
  // The same scanners, second wordlist: the config and infrastructure files a
  // careless deploy leaves servable. `/api/v2/swagger.json`, `/.cloudfront/
  // config.js`, `/server/config/constants.js`, `/terraform.tfvars`,
  // `/k8s/limitrange.json`, `/tsconfig.prod.json`. Split from the row above
  // only because the words share nothing — the intent and the answer are
  // identical, and the answer is that a static export serves what is in `out/`
  // and nothing else.
  [
    'bot: config/infrastructure wordlist (404, nothing to find)',
    /(\/configs?\/|config\.(js|json|ya?ml)$|constants\.js$|settings\.json$|tsconfig[.\w]*\.json$|swagger|\.tfvars$|terraform|cloudfront|\/k8s\/|serverless\.ya?ml$|sftp\.json$|\.vscode\/|\.github\/|application\.ini$|database\.(xml|json|ya?ml)$)/i,
  ],
  // Third wordlist, sampled 2026-12-07: backups, logs, package-manager and VCS
  // files a careless deploy leaves servable (`/backup.tar.gz`, `/production.log`,
  // `/.npmrc`, `/.hg/hgrc`, `/node_modules/.package-lock.json`). Detail routes
  // are numeric ids, so none of these can collide with a real page.
  [
    'bot: backup/log/package-file wordlist (404, nothing to find)',
    /(\.(zip|rar|7z|tar|tar\.gz|tgz|bak|backup|save|old|orig|sql|log)$|\/backups?[./]|\.npmrc$|\/node_modules\/|\.hg\/|\/CVS\/|\.gitmodules$|^\/vendor\/?$|(yarn|package-lock|pnpm-lock|Pipfile)\.(lock|json|yaml)$|^\/\.git\.bak\/|docker-compose|amplify\.ya?ml$|config(\.[\w-]+)?\.(py|json)$|auth\.json$)/i,
  ],
  // Fourth wordlist, sampled 2026-12-13, when it was the entire unclassified
  // column (236 in 24h): shell histories, CI/VCS dotfiles, database dumps and
  // server config (`/.zsh_history`, `/.htpasswd`, `/redis.conf`, `/db.sqlite`,
  // `/elmah.axd`, `/appsettings.Production.json`). Bare names are anchored to
  // the root so a real route ending in the same word stays unclassified.
  [
    'bot: dotfile/history/db-dump wordlist (404, nothing to find)',
    /(_history$|^\/\.(bzr|circleci|config|nuget|drone|editorconfig|flowconfig|htpasswd|my\.cnf)\b|\.(conf|cnf|ini|toml|sqlite3?|axd|sql\.gz)$|^\/(Procfile|_profiler|core|config|env|env\.js|error_log|backups|nuget\.config|robomongo\.json|google-services\.json|amplifyconfiguration\.json)$|^\/appsettings[.\w]*\.json$)/i,
  ],
  // Fifth wordlist, sampled 2026-12-16 (196 in 24h, the whole unclassified
  // column): Spring actuator endpoints, Symfony profiler, CI dotfiles, editor
  // swap copies (`/actuator/env`, `/.travis.yml`, `/config.php~`). Root-anchored or
  // extension-anchored, so a real route can't land here.
  [
    'bot: actuator/CI/editor-copy wordlist (404, nothing to find)',
    /(^\/actuator\/|^\/(configprops|app\.config|ftpsync\.settings|parameters\.ya?ml|\.dockercfg|\.travis\.ya?ml|\.gitlab-ci\.ya?ml)$|^\/_profiler\/|^\/_darcs\/|^\/config\.[\w-]+\.js$|~$)/i,
  ],
  // Sixth wordlist, sampled 2026-12-23 (429 in 24h, the whole unclassified
  // column): self-hosted AI gateways and admin panels (one-api, LiteLLM, Dify,
  // Open WebUI, Flowise) and their databases. Whole paths or prefixes this site
  // never routes; a real API route (`/api/filter`, `/api/pro/ticket`) that
  // starts failing still lands in the unclassified column.
  [
    'bot: AI-gateway/admin-panel wordlist (404, nothing to find)',
    /^\/(v1|console\/api|api\/v\d+|model\/info|spend\/logs|v3\/api-docs|rest\/settings|helm)(\/|$)|^\/api(\/|\/(status|config|setup|keys|channel|option|env|env\.js|backup|user\/self|models|version|system|tags|openapi\.json|auth\/providers)\/?)?$|^\/((data\/)?[\w-]+\.db|(\.?mcp|\.claude|openapi|env|service[_-]account|asset-manifest|firebase|products|package|ngsw)\.json|\.dev\.vars|\.claude\/.+|\.vite\/.+|(docker-)?compose\.ya?ml|values\.ya?ml|settings\.py|service-worker\.js|uploads|files|storage|logs|bak|data|old|dump|backup|metrics|server-status|health|\.well-known|\.well-known\/openid-configuration)$/,
  ],
  // Sixth wordlist, sampled 2026-12-25 (159 in 24h, the whole unclassified
  // column): source and config files of stacks this site is not built on. No
  // route here ends in one of these extensions.
  [
    'bot: foreign-stack source wordlist (404, nothing to find)',
    /(\.(rb|py|pl|plist|prisma|config|ya?ml|properties|cookies)$|^\/cgi-bin\/|^\/(host\.json|env\.\w+\.js|api\/requestlogs)$)/i,
  ],
  // Sampled 2026-12-29 (49 of the 61 left over in 24h): one scanner looking for
  // proxy front ends and link pages, five fixed paths ten times each. Whole
  // paths only.
  [
    'bot: proxy/link-page wordlist (404, nothing to find)',
    /^\/(adb_hide_css|officialsite|manyvoices(\/zh)?|Alvin9999\/.+)$/,
  ],
  // Sampled 2026-12-30 (about 60 in 24h, the whole unclassified column): one
  // scanner on every host we own, the relays included, asking for paths it read
  // out of our own scripts. `/i/v1/logs` is PostHog's, but our client POSTs it
  // to PostHog; these are GETs to us. It also asks for `/api/gifts` and
  // `/api/push/pending` signed out: those 401s stay unclassified, because the
  // same line is how a broken sign-in would look.
  [
    'bot: app-manifest/API guess (404, nothing to find)',
    /^\/(graphql|i\/v1\/logs|api\/settings|register|\.pypirc|\.netrc|_next\/(build|routes)-manifest\.json)$/,
  ],
  // `pnpm seo:verify` asks for a page that cannot exist, to prove it is a 404.
  ['our own 404 check (seo:verify)', /^\/definitely-not-a-real-page$/],
  // IoT botnet probes, sampled 2026-12-15 (24 of the 30 unclassified 4xx in
  // 24h): router/DVR command endpoints a Mirai-style scanner asks every IP
  // for. Exact root names only, so no real route can ever land here.
  ['bot: IoT botnet probe (404, not a router)', /^\/(getcmd|aaa9|aab9)$/],
  // Android App Links verification. A device or a store crawler asks every
  // domain an app claims whether the domain agrees. This one does not publish
  // the file, so 404 is the correct answer and nothing is broken by it.
  //
  // It is classified rather than ignored because it would become signal the day
  // one of the apps in the footer declares reely.space as an associated domain:
  // then this 404 is the reason deep links open the browser instead of the app,
  // and it would be sitting here already looking familiar.
  [
    'android App Links probe (404, no app claims this domain)',
    /^\/\.well-known\/assetlinks\.json$/,
  ],
  // Bare TMDB paths, plus the fragments a naive crawler produces by splitting an
  // old CDN srcset URL on the commas inside it: "/tr:w-500,q-82,f-auto/w500/x.jpg"
  // becomes a request for "/f-auto/w500/x.jpg". Every image URL the site actually
  // emits is absolute and correct, so 404 is the right answer to all of these.
  //
  // The fragment is matched ANYWHERE in the path, not just at the root: a crawler
  // that resolves the same fragment relative to the page it found it on asks for
  // "/movies/f-auto/w500/x.jpg". Measured 2026-08-03 — anchoring at "^/" left
  // those in the unclassified column, which is the one column meant to be signal.
  [
    'bot: image crawler on stale/mis-split URLs',
    // `c-at_max` was added to the transform string (lib/tmdbConfig.ts) after
    // this list was written, and it is the LAST parameter, so it is the
    // fragment a comma-splitting crawler is left holding most often:
    // "/c-at_max/original/abc.jpg". Missing it left those in the unclassified
    // column looking like a new failure. A transform parameter added there has
    // to be added here.
    /^\/[A-Za-z0-9_-]{20,32}\.(jpg|png)$|\/(f-auto|f-webp|pr-true|c-at_max|q-\d+)\//,
  ],
  [
    'bot: doubled path from bad referrers',
    /^\/(movies|tv-shows)\/\d+\/(movies|tv-shows)\/\d+/,
  ],
  ['stale-deploy clients (chunk 404 → client reload)', /^\/_next\/static\//],
  ['prefetch of non-prerendered id (page itself works)', /__next\._/],
  // A crawler appending .txt/.xml to a real route, guessing at a plain-text or
  // sitemap twin that this site never published.
  ['bot: guessed .txt/.xml twin of a real route', /\.(txt|xml)$/],
  // Cloudflare's own RUM beacon POSTs here. Under `output: 'export'` there is
  // nothing to answer it, so the asset handler returns 405. Harmless — RUM is
  // not a data source we use (see scripts/cf-health.mjs; PostHog does web vitals).
  ['cloudflare RUM beacon (405, unused)', /^\/cdn-cgi\//],
  // Guessed conventional paths that were never routes here. The CMS-flavoured
  // names (wordpress/cms/feed/site/main) come from the same scanners as the
  // .php probes above, just without an extension to give them away.
  [
    'bot: guessed conventional path',
    // `/Login` with a capital is a scanner; `/login` stays news, someone may link it.
    /^\/(static|wp|new|blog|assets|include|files|wordpress|cms|feed|site|main)\/|^\/(private|Login)$/,
  ],
  // Guesses at where another site keeps its icon. Ours are all at the root
  // (/favicon.ico, /apple-touch-icon.png), and a 404 on one of those is real, so
  // only a folder or a doubled extension matches.
  [
    'bot: guessed icon/logo path (404, ours are at the root)',
    /^\/.+\/[^/]*(favicon|logo)[^/]*\.\w+$|^\/favicon\.\w+\.\w+$/i,
  ],
  // Chrome asks every origin for this before using the private prefetch proxy.
  // Not a bot and not an error — 404 means "no opinion", which is the answer we
  // want. It recurs daily, so it is classified rather than left as noise.
  ['chrome private prefetch proxy probe', /^\/\.well-known\/traffic-advice$/],
  // Freebase ids TMDB sends with a series ("/m/02yylz", "/en/lost"). Every series
  // page carried them until 2026-12-29 (services/series.ts), and Googlebot asked
  // for them as pages. It retries old 404s for weeks; a count that does not fall
  // means they are back in the data.
  [
    'crawler: Freebase id read out of old page data (404, no longer sent)',
    /^\/(m\/0|g\/1)\w+$|^\/en\/\w+$/,
  ],
  // A crawler lifting the bare token `null` out of inline JS and resolving it
  // as a relative URL: /person/31 → /person/null, / → /null. 175 in 24h on
  // 2026-11-20, ~95% meta-webindexer; no href, src or JSON-LD url renders it.
  ['bot: relative "null" lifted from page JS (404, no such link)', /\/null$/],
]

/**
 * Statuses that are benign for a structural reason rather than a path pattern.
 * Tried only AFTER the path buckets above, so `/sw.js` stays "blocked scrapers"
 * instead of collapsing into the generic 403 row.
 *
 * 403 — nothing in this architecture can emit one. The Worker's own statuses are
 *   200/400/404/405/500 (cloudflare/worker.js), and Workers Static Assets answers
 *   200/304/404/405. So every 403 on this zone was produced by Cloudflare ahead
 *   of the origin: our WAF rules, or the zone security level challenging a bad
 *   reputation IP. Sampled 2026-08-03 — PerplexityBot, coccocbot, Go-http-client
 *   on /favicon.ico, and a UA-spoofing scanner POSTing to /. All working as
 *   designed. A real user wrongly blocked would show up as this bucket jumping,
 *   and a blocked *search* crawler already fails checkCrawlers() above.
 * 405 — a non-GET to a GET-only path. Bots POST at detail pages, and tabs still
 *   running the pre-static-export bundle retry a Server Action POST against the
 *   page URL, which is now a plain asset. Both are correct 405s.
 * 499 — the client hung up before the response was written. Not our failure.
 */
const STATUS_BUCKETS = [
  ['edge-blocked/challenged by Cloudflare (403, by design)', 403],
  ['non-GET to a GET-only path (bots + stale Server Action tabs)', 405],
  ['client disconnected mid-request (499)', 499],
  // Only RATELIMIT_RULE in scripts/cf-waf-setup.mjs answers 429: the Worker
  // never does, and verified + allowlisted crawlers skip the rate-limit phase.
  // 300 detail pages in 10s from one IP is a scraper, not a person (790 of
  // these sat in "unclassified" on 2026-11-12 and buried the column).
  ['rate-limited scraper, 300+ detail pages/10s per IP (429, by design)', 429],
]

/**
 * Percent-decoding is not cosmetic here, it is what makes the buckets above
 * work at all.
 *
 * Measured 2026-09-19: 1,551 requests sat unclassified, and every one of the
 * top twelve was a secret scanner writing its dots as `%2e` —
 * `/database%2exml`, `/token_sqs%2etxt`, `/opt/aws_credentials%2ejson`. That is
 * a deliberate filter-evasion trick, and it beat the extension buckets by
 * construction: `/\.(txt|xml)$/` cannot match a path with no `.` in it. Any
 * scanner can evade every pattern in this file the same way, so the decode
 * belongs here rather than as a twelfth regex that only covers `%2e`.
 *
 * Decoded once, defensively: a malformed sequence throws on `decodeURI`, and a
 * scanner sending one is exactly the caller least entitled to break the report.
 */
const decodePath = (path) => {
  try {
    const decoded = decodeURIComponent(path)
    // Collapse the traversal form too, so `/a/%2e%2e/b` does not read as a
    // literal segment. The path is only ever matched against, never fetched.
    return decoded.replace(/\/{2,}/g, '/')
  } catch {
    return path
  }
}

/**
 * 4xx that only one status on one path explains. `pnpm relay:canary`
 * (.github/workflows/relay-canary.yml, hourly) POSTs `{}` to the ticket
 * endpoint and passes only on its 400, which proves the route is alive without
 * a session. Any other status on that path (401, 402) is a real refusal and
 * stays unclassified.
 *
 * The player's resolve answers 404 when the provider lacks the title
 * (reely-pro-player src/worker.mjs, `providerLacksTitle`): the viewer gets the
 * fallback servers and the day's trial back, and PostHog counts it as
 * `noStream`. Its 502 is the failure, and that one is a 5xx.
 */
const EXACT_BUCKETS = [
  [
    'player: provider has no stream for this title (404, trial refunded)',
    '/api/stream/resolve',
    404,
  ],
  [
    'relay canary: deliberate empty ticket request (400, by design)',
    '/api/pro/ticket',
    400,
  ],
]

export const bucketFor = ({
  clientRequestPath,
  clientRequestHTTPHost,
  edgeResponseStatus,
}) => {
  const relay = relayHostBucket(clientRequestHTTPHost, clientRequestPath)
  if (relay) return relay
  const exact = EXACT_BUCKETS.find(
    ([, path, status]) =>
      path === clientRequestPath && status === edgeResponseStatus
  )
  if (exact) return exact[0]
  const path = decodePath(clientRequestPath)
  return (
    BUCKETS.find(
      ([, re]) => re.test(path) || re.test(clientRequestPath)
    )?.[0] ??
    STATUS_BUCKETS.find(([, status]) => status === edgeResponseStatus)?.[0]
  )
}
