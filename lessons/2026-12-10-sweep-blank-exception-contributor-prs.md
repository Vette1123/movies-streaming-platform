# Sweep: blank exception, contributor PRs, README

## What

- PostHog `01a25bab-ab61-7031-8b0b-d2c9d0cb22d6` (GitHub #319, "Error" with an empty
  message): one Edge-on-iOS (EdgiOS 132) visitor sent 9 events. Each was an unhandled
  `Error` with value `""` and no stacktrace, 0.8 s after the stall hop loaded a
  third-party embed. **Noise.** `isBlankException` in `lib/error-noise.ts` drops any
  event where every exception has no frames and no message. Suppressed in PostHog.
- Six contributor PRs (#320, #316, #315, #314, #312, #311) merged after all six passed
  every check together on one throwaway branch: 1532 tests, lint, typecheck, format.
  #310 duplicated #311, which also covered `section-error-boundary.tsx`, so #310 was
  closed with credit.
- `tests/scripts-doc.test.ts`: `docs/scripts.md` (from #315) must list exactly the
  `package.json` scripts.
- README: license badge and section, a contents line, explore links to the live routes,
  the JSON-LD types the pages really emit, and the share image is pre-rendered (the
  README said "dynamic"). The lint row says tsgolint (it said "TS 6"). The two 🤝
  headings were told apart.
- The Cloudflare health check was clean: 0 kills in 18.1k invocations.

## Mistakes

- Entering the worktree before spawning the two read-only sweep subagents blocked their
  shell commands against the main checkouts. They had to be run again with
  `pnpm --dir`. Spawn the read-only sweeps first, then isolate.
- The first yt-dlp timing in the downloader half of this sweep (lesson in that repo) was
  measured cold and looked like the bottleneck. It wasn't. Time the real route
  (`link:probe`) before blaming a component.
- The README said "dynamic OG image generation" for months after the move to a
  pre-rendered image. A README states a fact, and nothing checked it.

## What worked

- Merging every open PR onto one integration branch and running the full check set
  once. Six reviews needed one test run, and a conflict between two PRs would have
  shown there before anything reached main.
- Grouping the PostHog events by UA and by time since the embed loaded settled
  "ours or not" in one query.

## Rules

- An exception with no message and no stack is dropped. Our own failures always carry
  one of them.
- A hand-maintained table that mirrors code gets a test that diffs the two.
