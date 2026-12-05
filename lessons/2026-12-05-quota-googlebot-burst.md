# "50% usage" was a verified Googlebot burst after the sitemap grew

## What

- Asked "reely 50% usage why? fix that". `pnpm cf:health 3 --quota` projected 53,200 invocations/day (53% of cap);
  `cf:health 24 --quota` said 31,327 (31%). Kills 0, eyeball 5xx 0, D1 writes 9,072 (9%), log events 16%.
- Per hour (account `workersInvocationsAdaptive` by `datetimeHour`): ~0.8–1.5k/h all day, then 2.0k at 19:00 and
  3.1k at 20:00 UTC, back to ~1.5k/h by 21:00.
- Per hour per UA (zone `httpRequestsAdaptiveGroups`, `cacheStatus: none`, status < 400): Googlebot went
  ~100/h → 986 (19:00) → 1,331 (20:00) → 280 (21:00). `verifiedBotCategory` = "Search Engine Crawler", so it is the
  real Google. The sitemap index `lastmod` was 19:39 UTC that day (the ratings/sitemap commit), so Google was
  fetching the new tail ids, which is the indexing the SEO work is for.
- Fix: none to the site. Googlebot is never throttled (robots.ts says why). The 24h rate is 31% and the peak hour
  sustained all day would still be ~79k, under the cap.
- meta-webindexer is the steady load: 13,255 Worker requests in 24h (~43%), verified "Page Preview", ignores the
  `*` group's Crawl-delay 10 (that would cap it at 8,640/day), and Meta sent 0 referred sessions in 30 days
  (PostHog `$referring_domain`). It stays allowed (owner, 2026-11-12: allow AI search crawlers); the trade is the
  owner's to make.

## Mistakes

- Assumed the "50%" was account-wide and other Workers shared the cap. The account query showed 97% of it is the
  site Worker; the relay is ~800/day.
- `cf:mix` undercounts on a tail crawl: it groups by (UA, path), every tail id is its own row, and the
  `limit:10000` truncates. It said 5.5k for meta-webindexer where a `userAgent_like` count said 13.3k. Use a
  `userAgent_like` filter per crawler with a `datetimeHour` dimension for totals.
- `clientASNDescription` and `clientAsn` are not available on this zone's plan; `verifiedBotCategory` is, and it is
  the field that settles "is this the real Googlebot".

## What worked

- The 2026-12-04 rule: read invocations per hour before acting on a projection. It turned "53%" into "one hour".
- `verifiedBotCategory` + sitemap `lastmod` named the cause in two queries.

## Rules

- A 3h quota projection over 50% with a verified search crawler as the riser is a crawl burst: check the
  sitemap `lastmod` and the next hour before touching the WAF.
- Never block or throttle Googlebot or Bingbot for quota; find a leak (no page behind it, like Claude-SearchBot on
  `/api/`) or ask the owner.
