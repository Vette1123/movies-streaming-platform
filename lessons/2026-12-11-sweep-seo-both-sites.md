# Sweep, 11 Dec: SEO on Reely and the downloader, three contributor PRs

## What

- Reely: `seo:verify` 71/71 live, `seo:daily` OK (9 sitemaps read by Google with 0 errors,
  Bing 0 crawl issues, Bing submit throttled as usual), `cf:health 72` 0 kills in 57.7k
  invocations, 0 failed search-crawler requests, eyeball 5xx 0.004%.
- GSC (28 days to 2026-12-09): 58 clicks, 3,997 impressions, no striking-distance query. The
  pages flagged noindex / alternate-canonical / duplicate (/movies/281338, /27, /640, /1227877,
  /546554) all serve 200, `index, follow` and a self www canonical live: stale crawls, already
  in the daily Request Indexing queue.
- Downloader: `seo:verify` 95/95, `seo:daily` OK, 91 of 95 indexed, the 4 others inside the
  request cooldown, `cf:health` stopped no crawler. Landing-page changes wait for the
  2026-12-18 re-check in that repo's lessons; the home title (2026-11-13) leads with the query
  words and drives most clicks, so it was left alone.
- Contributor PRs #322, #323 and #324 (tests only) merged after one combined run: 19 tests,
  typecheck, lint, format.

## Mistakes

- Ran eight network scripts at once (verify, daily, gsc, pending in both repos). Three
  failed: an oauth2.googleapis.com connect timeout, an ECONNRESET, and the downloader's
  "live sitemap unreadable". All three passed when rerun one at a time. Nearly "fixed" the
  downloader's sitemap fetch UA, because a curl probe with a curl UA got a WAF 403. The
  script's own UA got 200.
- The ledger commit left out `[skip ci]`, so it set off one extra deploy.

## Rules

- Run the search-engine scripts one at a time. A parallel batch fails on its own network
  contention.
- Before blaming the WAF for a script's 403, probe with the script's own User-Agent. curl's UA
  is challenged by design.
