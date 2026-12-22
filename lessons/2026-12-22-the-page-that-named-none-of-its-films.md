# The page that named none of its films

## What

- **Google was ranking old copies, and nothing told it so.** 40 of 40 sampled pages were indexed, on copies crawled 2-7 December: before the cast (12-19) and the other names (12-22) were added. Title, person and franchise URLs had no `<lastmod>`. They now carry one hand-typed day, `DETAIL_PAGES_CHANGED_AT` (`lib/sitemap-ledger.ts`).
- **25 of 56 franchise pages were crawled and not indexed.** The film names were only in poster alt text and a hover card. Each film now has its name, year and score under its poster, in an ordered list; tail pages from the Worker carry the same intro, the full overview and the films in release order.
- The intro said "released" about films that are not out yet (Air Bud Returns, 2027). It says "spans" now. An unrated film shows no score, or "NR", never "0.0".
- `seo:gsc` read only the first page of queries, clicks first. It reads all of them (2,261 in 28 days) and names rank-tracking bots apart ("ladies special", 366 impressions).
- **The usage report blamed the rescue server.** vidfast read 52% failing because the viewers hopped onto it after a stall were not counted as loads. Over loads it is 15 of 55 (27%). vidlink was blamed the same way on 2026-11-17.
- `icons:verify` failed on a `?v=2` splash href that was fine. Lighthouse from CI now says our own WAF refused it.
- posthog-js, use-debounce and wrangler are current.

## Mistakes

- Took "52% failing" as a broken server and was about to reorder the slots. One query by event showed 125 switches to it that the report never read. Check the denominator before the server.
- Put `dir="auto"` on the title alone. The Arabic name went right while its year and score stayed left. The direction belongs on the block that holds both.
- `ui-shots` empties its output folder, so a second run deleted the shots a reviewer was about to open. One folder per run.
- First probe used the Chrome 131 user agent, which our own rule blocks as a frozen scraper, and `/movies` looked blocked for everybody. Use a current user agent to ask what a visitor sees.

## What worked

- Comparing the crawl date of each sampled page with the date of the change. "Not dropped, only stale" came from that, and it pointed at `<lastmod>`.
- Worst-case film names (one letter, 68 letters with no space, Arabic, Thai, no date, no score) on one page.

## Rules

- Bump `DETAIL_PAGES_CHANGED_AT` when the text, links or JSON-LD of title, person or franchise pages change. Never the build time.
- A failure rate is failures over loads, and an automatic hop is a load.
- Never give Lighthouse the CI header: it sends it to every host the page loads from.
- Titles stay as they are until the 2027-01-16 re-check. Look at the same time at franchise pages (25 of 56 not indexed) and the crawl dates. Check `cf:health` on 2026-12-24: new dates can bring Googlebot back in numbers (peak 2026-12-05 was about 1,331 requests an hour, well under the cap).
