# Worker headroom: the 61% was history, and the one live leak was Claude-SearchBot

## What

- `pnpm cf:health 24` said 57.7k invocations (58% of cap). Per hour it was 3.4k at 12:00 UTC on 3 Dec, 2.0k overnight and 0.7k from 09:00 UTC on 4 Dec, after the crawler refusals of 2d32325 went live. The live rate is about 18k a day (18% of cap); the 24h figure is mostly the morning before the fix.
- New `pnpm cf:mix [hours]` (`scripts/cf-mix.mjs`): Worker-answered requests (`cacheStatus: none`, status < 400) by route and user-agent. Last 24h, sampled, 22.8k rows:

| Route                            | User-agent           | Requests                     |
| -------------------------------- | -------------------- | ---------------------------- |
| /movies/                         | Googlebot            | 4,202                        |
| /tv-shows/                       | meta-webindexer      | 2,222                        |
| /movies/, /tv-shows/             | bingbot              | 1,798 + 1,742                |
| /api/stream, /api/season-details | meta-webindexer      | 1,422 + 1,290                |
| /movies/                         | browsers             | 1,324                        |
| /api/media                       | **Claude-SearchBot** | 530 sampled; 3,864 unsampled |
| /api/media                       | Googlebot            | 450                          |

- Claude-SearchBot is the only leak that is still live and has no page behind it: 3,864 `/api/media/` and 171 `/api/collection/` calls in 24h, every id distinct (cache hit rate zero), and no page fetch. It is already in the inline-payload list, but it never loads a page, so inlining cannot help.
- Fix: `config/crawler-no-api.json` (`["Claude-SearchBot"]`). robots.txt gives it a group with pages allowed and `/api/` disallowed. `BLOCK_RULE_FIRST` gets a fourth clause (that UA on any `/api/` path), and `scripts/lib/crawler-403.mjs` stops `cf:health` grading that 403 as an outage. Googlebot and Bingbot are untouched.
- Saving: about 4,035 a day, 4% of the cap and ~22% of the live rate (4,035 / 18,000).

## Mistakes

- First `cf:mix` filtered on `cacheStatus: dynamic`: 343 rows, all `/file/`. Worker answers here are `none`, assets are `hit`/`miss`. Check the dimension's values before trusting a filter.
- A shell heredoc-in-`node -e` rewrite swallowed backslashes (`\w*` became `w*`) and a template literal. Edit files with the Edit tool.
- `/movies/` ClaudeBot at 10k looked like the top consumer. All of it was already a 403 (cache none, status 403): the refusal working. Filter status < 400 before ranking.

## What worked

- Per-hour invocations (`workersInvocationsAdaptive` by `datetimeHour`) separated "still happening" from "already fixed" in one query.
- Red/green: the two new tests failed against HEAD's `robots.ts` and `crawler-403.mjs`, passed with the change.

## Rules

- Read invocations per hour before acting on a 24h projection.
- A crawler allowed on pages is not allowed on `/api/` by default: check whether it ever fetches a page.
- A WAF clause added to `BLOCK_RULE_FIRST` stays one rule (the free plan takes five). It lands only after `pnpm waf:apply`.
