# 2026-12-19: every show on /start had no name

## What

- `seo:verify` was 97/98 live: `/start` had 12 empty `aria-label`s, one per series tile.
  `seriesDTO` renames `name` to `title`, and the page still read `item.name`.
- `tasteCandidates` (`lib/taste.ts`) now builds both shelves through `getMediaTitle`, and drops a
  row with no name. Red with the old read (2 tests), green with the fix. Local `/start`: 24 named
  tiles, 0 empty.
- `seo:verify` now fails any snippet page with an empty `aria-label`.
- The rest was green: 1667 tests, lint, typecheck, PostHog 0 open, GitHub 0 issues, 0 worker
  kills in 20,497 invocations (20% of cap), 0 eyeball 5xx in 104,979 requests.
- 404s on `/safari-pinned-tab.svg` are intended (`verify-icons.mjs` asserts them).

## Mistakes

- The fix and its check sat uncommitted in the main checkout from 12-17 while the bug stayed live.
  Only that slice was landed here. The billing, referral, image and migration edits beside it
  belong to another unit of work and were left alone.

## Rules

- A small live fix ships on its own, not inside a larger unfinished batch.
- Read a list title through `getMediaTitle`, never `item.name` or `item.title` directly.
