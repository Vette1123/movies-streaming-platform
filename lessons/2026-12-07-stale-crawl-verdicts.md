# Stale crawl verdicts: Dune and Rocky were held out by an August crawl

## What

`seo:pending` listed 8 title pages as "Alternate page with proper canonical tag", "Excluded by
'noindex' tag" or "Duplicate without user-selected canonical", inspected as recently as
2026-12-06. Today, fetched as Googlebot, every one of them serves 200 with `index, follow` and
a self-canonical.

The URL Inspection API's `lastCrawlTime` explained it. Google had not crawled them since
2026-04-10 (Top Gun: Maverick) or Aug 28 to Sep 27 (Dune: Part Three, War for the Planet of the
Apes, Rocky, 9 Songs, I Play Rocky, Ebenezer). Those crawls saw the old shell: `userCanonical`
was `/` and the fallback's `noindex` was still in the HTML. Inspection reports the last crawl's
verdict, so a daily re-inspection kept re-reading a months-old page.

`REQUESTABLE` treated those states as "Google decided from the page", so they were never picked.
Now the ledger keeps `crawled` (from `lastCrawlTime`), and any verdict from a crawl older than
`STALE_CRAWL_DAYS` (30) is requestable. It ranks after server errors and before the
unknown/discovered pages. The 11 affected ledger rows were backfilled from today's inspections,
so today's picks lead with them.

## Mistakes

- The 6 Dec sweep fixed the same blind spot for "Server error" only, by state name. The real
  question was never the state. It was whether the crawl behind it still describes the page.
  `lastCrawlTime` was in every API answer the whole time, and the ledger dropped it.
- The 4 Dec lesson read "Alternate page" as a decision to leave alone without checking which
  canonical Google saw (`/`, a bug since fixed).

## What worked

- Fetching each URL as Googlebot first (current state), then inspecting with
  `googleCanonical`/`userCanonical`/`lastCrawlTime` (Google's state), and comparing the two.

## Rules

- Never read a coverage state without its `lastCrawlTime`. A verdict older than the fix it
  describes is a request, not a decision.
- social-media-downloader carries the same `scripts/lib/seo-pending.mjs`; it does not have this
  change yet.
