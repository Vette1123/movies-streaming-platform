# Sweep: IoT botnet probes, and three 404 titles TMDB dropped

## What

- test 1655/1655, lint, typecheck, `seo:verify` 71/71, PostHog 0 open, no open
  GitHub issues or PRs, last CI runs green.
- Cloudflare 24h: 0 kills of 16,907 invocations (17% of cap), 1×503 in 77,517
  requests, CPU p99 16.9 ms (a gauge; kills are the gate). `cf:cpu` peaks on
  `/movies/` and `/tv-shows/` are the tail-id fallback, as in every sweep since
  2026-12-13.
- 24 of the 30 unclassified 4xx were IoT botnet probes (`/getcmd` ×12, `/aaa9`,
  `/aab9`). New exact-name bucket in `scripts/lib/cf-buckets.mjs`; the column
  is 30 → 6.
- The other 6: `/tv-shows/317721`, `/185213`, `/310429`. TMDB answers 404 for
  all three, so the site's 404 is correct.
- GSC: 416 of 936 inspected not indexed; the daily Request Indexing task is
  armed (`gsc-index-daily.ps1 -Check`) and picks its 2 Reely URLs itself.

## Mistakes

- Ran `node ~/.claude/worktree.mjs setup` from the main checkout while meaning
  the downloader worktree; it printed "in the main checkout, nothing to do".
  Without `cd`, start it with an explicit working directory
  (`Start-Process -WorkingDirectory`).
- `powershell -File` from Git Bash on the `.ps1` failed with a parser error;
  call it from the PowerShell tool instead.

## What worked

- Asking TMDB about each 404 id before calling it a regression (the 12-14 rule).

## Rules

- A scanner bucket for bare words is exact and root-anchored (`^/(getcmd)$`),
  with a guard case proving `/movies/<word>` stays unclassified.
