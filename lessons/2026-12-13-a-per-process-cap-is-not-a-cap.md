# A per-process cap is not a cap

## What

- `pnpm build:cf` failed twice on `TMDB API error: 429` — `/collection/531241`,
  then `/collection/479888` — while every CI deploy stayed green. The cause was
  not TMDB: the semaphore in `lib/fetch-client.ts` is a module global, so it caps
  requests **per process**, while `next build` prerenders across a worker pool.
  The flat value of 6 had been sized for the CI runner: 3 workers x 6 = 18, which
  is exactly what TMDB tolerates. Next derives the pool from the core count
  (`availableParallelism() - 1`), so this 12-core box ran 11 x 6 = **66** in
  flight. The bug could only exist on a machine bigger than the runner, which is
  why no CI run ever saw it.
- Fixed by making the pool and the semaphore agree: `next.config.mjs` caps the
  export pool at 6 and publishes the count it will use in `REELY_BUILD_WORKERS`
  (Next's worker pool spreads `process.env`, so every render worker inherits it);
  `lib/build-concurrency.ts` divides the 18-wide budget by that count (CI keeps
  6, six workers get 3, eleven get 1). A plain `next build` publishes its own
  count too — it was the same landmine behind a different entry point.
- Same build afterwards: 6 workers, 2,656 pages in 26s, no 429s.
- `cf:health` after the deploy: 0 kills, 0 eyeball 5xx of 16,493 requests,
  1.30 subrequests/invocation. The only new unclassified 4xx was a crawler
  guessing `/images/favicon.ico` (now an alias, alongside `/img/`,
  `/icon/` and `/favicon.png`); the other 13 were correct 404s — a TMDB person
  id outside the committed people set (nothing we render links to it), four
  titles TMDB has removed, one probe. Prefetch-of-tail-id 404s fell from 362/day
  to 19.

## Mistakes

- I wrote "the build never calls OMDb" in three places, in this session and in
  the docs, and it is false. `services/omdb.ts` does ask — after the disk cache
  and the committed snapshot, when `OMDB_API_KEY` is set, under an 800/day budget
  in `.cache/media-ratings/budget.json`. What is true is narrower: the **deploy**
  asks nothing, because `deploy.yml` passes no key to the build step. The wrong
  version had already propagated to `AGENTS.md`, `.claude/rules/data-access.md`,
  `lib/media-ratings.ts`, `lib/omdb-cache.ts`, `scripts/refresh-media-ratings.mjs`
  and `.gitignore`. A local build spends real quota (787 → 723 across two runs
  today), which is the proof the claim was wrong.
- `services/omdb.ts` also appended every id the build asked about to
  `.cache/media-ratings/wanted.json`, "so the refresh command knows what is
  missing". Nothing read it: `ratings:refresh` enumerates the catalogue itself,
  and on CI the file is never written at all because the build gets no key. It
  was a read-modify-write of a growing JSON array on every OMDb call, for a
  consumer that did not exist. Deleted.
- `browser.screenshot` needs a visible desktop window. It was not visible, so
  the framer-motion 15 check was programmatic instead (hero computed `opacity: 1`,
  hero `<img>` complete with `naturalWidth > 0`, 32 title links, zero console
  errors, poster URL answering 200 `image/webp`). That is a weaker check than a
  screenshot and should be described as such, not as a visual pass.

## Rules

- Before trusting any concurrency limit, ask **how many processes hold it**. A
  module-global semaphore is `cap x pool` in aggregate, and a pool Next derives
  from the core count is different on every machine.
- Publish the number the workers must divide (an env var set in `next.config.mjs`,
  inherited by the pool) rather than hard-coding a guess about the pool size; a
  direct `next build` and the export build do not have the same pool.
- "The deploy never asks" and "the build never asks" are different sentences.
  When a workflow omits a credential, the doc has to name the workflow, because
  the code path it disables still exists for everyone running it locally.
- `AGENTS.md` is git-ignored in this repo; the shipped guidance is
  `.claude/rules/*.md`. Edit both, commit the latter, and check which one git
  actually tracks before assuming a doc change landed.
