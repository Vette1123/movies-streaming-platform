# Sweep: an empty library is a healthy library

## What

- The hourly Library canary had failed since the 2026-12-11 cleanup emptied
  the catalog (#326): it read `{ "titles": {} }` as "catalog answers but names
  no titles". An empty catalog only means tier 0 is out of the play path and
  every title resolves through the providers, which is the intended state.
- `readCatalog` in `scripts/library-canary.mjs` now passes an empty `titles`
  map and fails only a body that is not a catalog (null, no `titles`, an
  array). Pinned by `tests/library-canary.test.ts` (red without it:
  `readCatalog is not a function`). Live run against the real plane: exit 0.
- Rest of the sweep: PostHog 0 open issues; Cloudflare 0 kills of 21,446
  invocations (21% of cap), 11×503 in 82k requests; `seo:verify` 71/71.
  GSC's apex `reely.space/...` rows and the `noindex` on `/movies/281338` are
  stale: apex 301s to www, and the page now serves `index, follow`.

## Mistakes

- Yesterday's cleanup proved the catalog empty and moved on without running
  the canary that reads it. A change of state that a monitor watches needs
  that monitor run before calling it done; it then failed 24 times overnight.
- The canary's original rule ("at least one title") encoded the test clip's
  existence as health. A monitor's pass condition must be true of every
  intended state, including "nothing hosted".
- Entering a worktree mid-sweep cut off both read-only subagents' shells
  (they ran against the main checkout). Start subagents after the worktree, or
  point them at it.

## Rules

- After changing anything a canary reads, run that canary before closing.
