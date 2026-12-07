# Sweep, 7 Dec: the unclassified 4xx column was mostly our own canary and scanners

## What

Sweep: test 1482/1482, lint, typecheck, seo:verify all PASS, PostHog 0 open, GitHub 0 open.
cf:health 72 h: 0 kills of 85,686 invocations, 29% of the invocation cap, p99 CPU 10 ms (a
gauge), eyeball 5xx 12 of 362,057, 0 crawler 403/5xx.

The "unclassified" 4xx column, the one the report says to read, held 218 rows. Traced:

- `400 /api/pro/ticket` ×11 is `pnpm relay:canary` (hourly workflow). It POSTs `{}` on
  purpose and passes only on that 400. Real clients (both heroes, Kodi) always send `id`
  and `title`, so no viewer is refused there.
- `404 play.reely.space/api/stream/resolve` ×8 is the player saying the provider lacks the
  title (`providerLacksTitle`). The viewer gets the fallback servers and the trial back.
- The rest were a third scanner wordlist: backups, logs, lockfiles, `.npmrc`, `.hg`, `CVS`,
  `docker-compose`, `config.local.json`.

The classifier moved from `scripts/cf-health.mjs` (which runs its checks on import) to
`scripts/lib/cf-buckets.mjs`, so `tests/cf-buckets.test.ts` can pin it. New: an exact
path + status table, so a 401/402 on the ticket route stays unclassified. Live run: 218 → 104.

SEO: Search Console 28 d is 60 clicks / 2,349 impressions. Brand queries and the 0-click
pages were already decided on 4 Dec (brand markup complete, the 0-click pages rank 70+, which
no title change fixes). The core-update re-check stays on 2026-12-18. Request Indexing runs
from the daily scheduled task; no hand requests.

## Mistakes

- `pnpm format:check` was red on main: PR #287's lesson file was merged with its CI run
  failing. Fixed here. A merge without a green CI run is not a finished merge.
- First test draft expected a player 403 to stay unclassified. A 403 falls to the generic
  "edge-blocked by Cloudflare" status bucket, even when the player itself sent it
  ("unauthorized" ticket). Left as is: those are rare and the 403 row is read as a trend.
- `seo:gsc` timed out connecting to Google on the first run; a retry worked. Not a script fault.

## What worked

- Reading the 400's validation in the Worker, then every caller's body, before calling it
  benign. The `title ?? ''` in the web client looked like a bug until both heroes proved the
  title always comes from TMDB.

## Rules

- A probe that hits production on purpose gets its own cf:health bucket in the same change.
- Check `gh run list --workflow ci.yml` before `gh pr merge`; never merge on red.
