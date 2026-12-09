# Sweep, 9 Dec: main's lint was red, and vidlink moved movies to DASH-only

## What

- `pnpm lint` failed on main. `scripts/oss-stats.mjs` declared an `isBot` helper that nothing called
  (the bot filter is inline where external PRs are counted), and its `/\[bot\]$/` tripped
  `prefer-string-starts-ends-with`. Deleted the dead helper. `oxfmt` also flagged
  `docs/oss/UPSTREAM-CANDIDATES.md`, which is now formatted.
- Relay canary #294 (all 3 titles "no stream") is still live, and the cause has changed since 12-08.
  vidlink's `/api/b/movie` now sends decoy rungs for every movie, Inception included, when the
  request says `X-Playback-Environment: standard`. Decoys seen: `fzmovies.cms`, `fzmovies.net/...htm`
  and `ailok.pe`. A residential IP gets the same decoys as the VM, so egress is not the cause.
- vidlink's own page still plays movies. Its client sends `dash-hevc` (Chrome with HEVC MSE) or
  `webkit`. With either value the answer is a DASH `index.mpd` with `playlistHeaders` (a cookie) and
  `requiresProxy`, and vidlink's own module rewrites it to `surge.flooderrr.store/sacdn/...&sc=<cookie>`.
  `hls` and `dash` still get the decoys. TV still gets real files under `standard`.
- To play movies again, the relay must request `dash-hevc` and proxy the `.mpd` and `.m4s` with
  the cookie, and the player needs a DASH path. The streams are HEVC, so Firefox cannot play them.
  Until then, movies play through the embed servers that the player falls back to for each title.
  The diagnosis is on #294.
- SEO: the two "noindex" and "duplicate" title pages in the pending list (`/movies/281338`,
  `/movies/361743`) are verdicts from crawls in August and April. Live, both serve
  `index, follow` with a self-referencing canonical, and the daily task requests them.

## Mistakes

- A lint-red commit reached main. CI's lint step did not stop the docs and script commit from landing.
- Searching vidlink's bundle for `linkType`/`resourceId` led nowhere. The answer was in the
  request header, which showed up only after reading every `/api/b` response the real page made.
  Next time, compare the request headers between our client and the real page first, then
  compare the bodies.
- A `fetch()` run from inside the vidlink page again returned the decoy body, because it did not
  send the header. That body looked the same as ours and nearly led to "the browser gets decoys too".

## What worked

- Running the relay's own `vidlinkToken`/`vlHop` with the env value as a variable, on the VM
  (`/tmp/rr`, `deno install` first) and locally via `npx deno`. One call per environment value
  settled it.
- `performance.getEntriesByType('resource')` on the real page named the hosts that played
  (`surge.flooderrr.store /sacdn *.mpd, *.m4s`).

## Rules

- When a provider starts sending decoys, compare the request with its own player's request
  (headers, env flags) before reading the body.
- A decoy-only answer for every title in a class (all movies) is an outage of that class, not a
  set of per-title gaps.
