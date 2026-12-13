# Sweep: a fourth scanner wordlist

## What

- Local `main` was 3 commits ahead of `origin/main`: the TMDB pool budget fix
  for many-core machines, next 16.5.1 + framer-motion 15, and the OMDb doc fix.
  Typecheck, lint, format and all tests passed on them. Another session pushed
  them (rebased) while this PR was open, so the PR conflicted; a rebase dropped
  them as already applied.
- `cf:health`: 0 kills, 0 eyeball 5xx, invocations 23% of cap, PostHog 0 open,
  relay canary 3/3. Worker CPU p99 12.2ms, the same gauge as the morning sweep
  (tail-id fallbacks), no kills.
- All 236 "unclassified" 4xx came from a fourth scanner wordlist: shell histories,
  CI/VCS dotfiles, DB dumps, server config. It is a new bucket in
  `scripts/lib/cf-buckets.mjs`, which takes the column from 236 to 34.

## Mistakes

- Read `/person/1780975` (a real TMDB person, 404 on the site) as a possible
  dropped person. It was never in `data/people.json` and nothing links it, so a
  crawler guessed it. Check `git log -S<id> -- data/people.json` before calling
  a person 404 a regression.
- The morning sweep printed only the top 12 unclassified rows, so it missed that
  the whole column was a single wordlist. Raise the slice locally to see all of
  them before deciding a column is noise.

## What worked

- Red first: 33 new cases failed, plus a guard case that keeps `/person/<id>`,
  `/collection/<id>`, `/genre/history` and `/movies/550/core` unclassified.
- Root-anchoring bare names (`^/core$`, `^/config$`) so a real route ending in
  the same word can never be bucketed.

## Rules

- A wordlist bucket matches root-anchored names or unmistakable extensions
  (`.htpasswd`, `.sqlite`), never a bare word anywhere in the path.
- Person 404s stay unclassified on purpose: that is how a dropped person set
  shows up.
