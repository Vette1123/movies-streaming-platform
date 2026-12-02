# The daily Request Indexing task serves this site too, 2026-12-02

## What

- `~/.claude/gsc-index-daily.ps1` only ever requested mohamedgado.com: 18 of 18 logged requests since
  11-28, so this site's picks never went out. It now splits the ~10 per-account slots
  6 mohamedgado.com / 2 reely.space / 2 socialdownloader.space; a site short of picks hands the rest on
  (`Select-Picks`, self-tested, seen red with the top-up removed).
- `pnpm seo:pending --urls` prints today's picks and nothing else (status to stderr). The runner reads it
  in a throwaway worktree of origin/main, logs `--requested` there, and pushes the ledger with
  `[skip ci]` (verified: no deploy ran for the ledger commit). The owner's checkout is never touched.

## Mistakes

- Three dry runs failed on different sites each time (git "Connection was reset", "Could not resolve
  host", a wrangler call). Nearly debugged the code; a hand run passed every time. It was this PC's
  network. Each site's pick read now retries once after 30 s, and an error carries the stack's head.
- The first ledger push set off a full deploy: a ledger is not a site change. `[skip ci]` in the body.

## Rules

- A shared quota with a fixed order starves the tail forever; give every site a floor.
