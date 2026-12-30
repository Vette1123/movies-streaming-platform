# Three crawlers took the headroom

## What

- **Crawled pages on the Worker doubled in three days:** 29,530 on 2026-12-27, then 36,083, 45,588 and 63,973. The last 3 hours projected to 73% of the daily cap, with the alarm at 50%.
- `SERankingBacklinksBot` went from 48 a day to 8,502, `KeenableBot` from 0 to 5,686 in its first day, `RiverBot` from 2,432 to 5,402. PostHog shows no visit from any of them in 60 days; Bing sent 254 sessions and Google 200.
- All three are in `config/blocked-crawlers.json` now, so robots.txt and the WAF refuse them.
- Googlebot rose too, from 667 a day to 8,604. That is the traffic the room is for.

## Mistakes

- **I read 57% and 69% of the cap as fine and shipped 5,463 more listed pages the same night.** Both numbers were past the 50% alarm this repo set for itself. The alarm runs a few times a day, not hourly as its cron says, and its last run had passed.
- I planned to report "watch the cap" and leave it there. Splitting the requests by user agent took one query and gave the answer.
- **The `ws` advisory was fixed in one lockfile of two.** `video/` is its own package with its own lockfile, and `pnpm audit` at the root never reads it. Dependabot opened three alerts there the same evening (`ws` twice, `js-yaml`). Overridden in `video/pnpm-workspace.yaml`.

## What worked

- Four days side by side, per crawler. A single day shows who is big; the four show who is new.
- Reading each crawler's own page before refusing it: River trains models, Keenable sells a search index to agents, neither is a search engine people use.

## Rules

- Before listing thousands of new pages, read the quota alarm's own number (`pnpm cf:health 3 --quota`), then who is spending it.
- A crawler is refused on three facts: its requests a day, its visits in PostHog, and what its own page says it does.
- An advisory is fixed when `pnpm audit` is clean in the root and in `video/`.
