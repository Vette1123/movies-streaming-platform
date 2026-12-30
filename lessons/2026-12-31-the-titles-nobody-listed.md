# The titles nobody listed

## What

- **About 3,900 films and 26,500 series of TMDB popularity 3 and up were in no sitemap.** The ledger learns from today's popular lists and, since 2026-12-23, from releases of the last 60 days. Whatever was new before that and never trended had no way in: Wolf Man (2025), The Naked Director, Kamen Rider Gotchard.
- **Google and Bing already showed people titles we never listed.** 95% of a sample had a synopsis and a poster.
- `pnpm sitemap:ledger --demand` adds both kinds, and runs daily in `ratings.yml`. The first run asked TMDB about 6,765 titles, 0 failed, and added 5,463: the ledger went from 101,738 to 107,785 with the day's other additions.
- **Popular titles come in a seventh a day, picked by `id % 7`.** Nothing to store, nothing starves, and the roughly 23,000 with a page worth listing arrive as about 3,000 a day. The Worker stood at 57% of its daily invocations.
- **`pnpm seo:pending` ranks by demand.** Reely gets two Request Indexing slots a day, and a fixed order spent them. After server errors and the few stale verdicts (5 today), the pages Bing shows most go first (`/tv-shows/342184`, 171 impressions and unknown to Google).
- Half of each inspection run goes to the oldest verdicts, then come pages never inspected. 24 franchise pages rewritten on 2026-12-22 still showed their verdict from 2026-11-23, because the top pages came due again every three days and filled the 60 slots.
- 200 inspections a run instead of 60, 14 at a time: 101 seconds. The quota is 2,000 a day.
- `ws` had a high advisory through wrangler and miniflare (GHSA-rx28-c24h-x234): overridden in `pnpm-workspace.yaml`.

## Mistakes

- **One 500 from Google ended the first run of 200 after 29 seconds.** The old code stopped on any error, which 60 calls a day rarely met. A 5xx or a dropped connection is now retried once and skipped, and the run still fails when more than half do.
- I counted titles seen by Google plus titles seen by Bing as one total. A title both show was counted twice.
- A `python -` probe at the top of a shell command hung for five minutes on the Windows Store alias, so the install and the live run behind it never started. The output file was empty and I took that for buffering.
- The independent review found three things I had passed: this file claimed demand decides every pick, a test for never-inspected pages passed on the old code, and a dropped connection still ended the run.
- A red check that pinned `startRow` to 0 would have looped forever. Break a paging function by its page size, not by its cursor.

## What worked

- Counting clicks per 1,000 listed titles by popularity before choosing the threshold: 13.8 for series of 2 to 5, 10.5 for 5 to 10, and 2.1 for films of 2 to 5.
- Fetching the 14 pages Google holds an odd verdict for (404, noindex, 5xx, canonical elsewhere). All answer 200, `index, follow`, with their own canonical. The verdicts are old crawls, so nothing needed a code change.

## Rules

- A job that adds "what is new" gets a one-time or rolling pass over what was new before the job existed.
- A queue with a daily limit reserves part of it for its oldest entries.
- More calls to an API means more of its passing errors: decide what one failure costs before raising the count.
- Judge the added titles by Bing clicks from 2027-01-31 on. If `pnpm cf:health` shows invocations past 80% of the cap, raise `MIN_POPULARITY` in `scripts/lib/sitemap-ledger.mjs`.
