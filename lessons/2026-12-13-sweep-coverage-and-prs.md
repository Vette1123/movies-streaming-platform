# Sweep: coverage tooling, and five PRs that were already the work

## What

- `pnpm test:coverage` exists (#309): `@vitest/coverage-v8`, `coverage.include`
  over `lib/`, `hooks/` and `services/`, `text-summary` + `json-summary`, and
  deliberately **no thresholds** — a percentage of `lib/` does not say whether
  the code that decides entitlement is covered, and a threshold invites tests
  that exist to raise a number. `docs/scripts.md` carries the row, which
  `tests/scripts-doc.test.ts` already pins to `package.json`. `/coverage` was
  already git-ignored. Baseline: 51.47% statements, 52.34% lines.
- The five open issues (#297-#301) were not unstarted work: each already had a
  green PR (#327, #328, #329, #330, #332). All five were merged after one
  combined check — octopus merge into a throwaway branch, then
  lint/typecheck/format/test once: 182 files, 1,612 tests green. Issues and PRs
  are now at zero open.
- Rest of the sweep, all green: Worker 0 kills of 22,416 invocations (22% of
  cap), 0 eye-5xx of 90,515 requests, 1.39 subrequests/invocation, PostHog 0
  open, `seo:verify` 71/71 against production, `images:check` all ok.
- Worker CPU p99 is 12.33ms against the 10ms nominal budget — a gauge, not a
  gate, and the route table explains it: `/movies/` and `/tv-shows/` are 87% of
  invocations (tail-id fallbacks at 4.09ms and 3.31ms average). Nothing to kill
  until kills appear.

## Mistakes

- I wrote all five test files before looking at the open PRs, then deleted
  451 lines of my own work. The issues were open; the work was not.
- My first `filter-options` draft asserted `regionName('ZZ') === 'ZZ'`, which
  passes whether the fallback upper-cases or not. Only the mutation check
  (fallback → `code.toUpperCase()`) showed the suite was still green. A test
  that claims "unchanged" has to feed a value whose case _could_ change.

## Rules

- Before writing a test for an open "good first issue", run `gh pr list`. An
  open issue means nobody has merged it, not that nobody has written it.
- Several one-file contributor PRs: octopus-merge into a scratch branch, run the
  four checks once, then squash-merge each on GitHub. Same as 2026-12-10.
- Mutation is the cheapest honesty check for a new test: break the helper on
  purpose, see red, restore. Tests that stay green there are decoration.
