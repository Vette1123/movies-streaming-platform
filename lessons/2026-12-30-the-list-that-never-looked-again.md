# The list that never looked again

## What

`pnpm seo:pending` skipped every page we had asked Google to index for the whole 14-day request
cooldown, so a page indexed since stayed on the not-indexed list. `toInspect` now inspects those
pages first, then the rest in rank order. `picks` alone keeps the cooldown, so no page is requested
twice in 14 days. The skip hid 16 pages, some last inspected on 2026-12-07.

After two runs on 2026-12-30: 1,114 inspected, 598 indexed, 516 not. `/tv`, `/movies/546554` and
four others left the list. `/movies/640` and `/movies/1307247` moved to "Crawled - currently not
indexed", `/movies/361743` to "URL is unknown to Google".

## Mistakes

- The first fix, copied from social-media-downloader, only removed the skip. Its test passed and it
  still left 13 of the 16 pages stale: re-checks here need about 177 calls a day against a limit of
  60, and those pages rank behind hundreds of others. The downloader has 105 URLs, so the same
  change was enough there. The live run showed the gap, not the test.
- The first check of the live pages sent a browser user agent and got 403 with `noindex` from the
  WAF challenge page. That says nothing about the page. Read `reely.space` with `siteHeaders()`.

## What worked

- Reading the ledger for "requested, not indexed, and due" before and after each run. It named the
  pages the fix had not reached.
- All 12 title pages still listed answer 200, `index, follow` and a self-canonical. Google's 5xx,
  noindex and canonical verdicts on them come from crawls between July and October.
  `/movies/361743` has no crawl date at all.

## Rules

- A cooldown on an action must not also stop the check that shows whether the action worked.
- A queue with a daily limit needs its must-do items first. Count what comes due per day against
  the limit before trusting rank order.
- A fix copied from another repo is checked at this repo's size.
