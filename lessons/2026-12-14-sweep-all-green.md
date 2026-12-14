# Sweep: all green, the leads were all explained

## What

- test 1652/1652, lint clean, `seo:verify` 71/71, PostHog 0 open, no open
  GitHub issues, last 10 CI runs green.
- Cloudflare 24h: 0 kills of 21,722 invocations (22% of cap), 1×503 in 89k
  requests, CPU p99 13.7 ms (a gauge; kills are the gate).
- `/tv-shows/317721` 404 ×4: TMDB itself answers 34 "not found" for that id.
  The 404 is correct.
- GSC "Server error (5xx)" on `/movies/1273221`, `/1301421`, `/1458300`: all
  serve 200 on www today; Google last crawled them in June/July. All three were
  requested 2026-12-06/08 and sit in the 14-day cooldown, so the picker is
  right to skip them. The daily GSC index job is armed (09:30).

## Mistakes

- Looked for an id in `data/sitemap-ledger.json` with `git log -S` and
  `git show`: the ledger is one huge JSON line, so the diff dumped 369 KB.
  Check membership with `node -e "require(...).tv.includes(id)"` instead.
- Before calling a GSC state a fault, read the ledger's `requested` date
  first; a request inside its cooldown is the system working, not a gap.

## What worked

- Two read-only sonnet sweeps (Reely + downloader) in parallel, ~2 min each;
  only their red lines came back here.

## Rules

- A title 404 is a fault only if TMDB still has the id; ask TMDB first.
