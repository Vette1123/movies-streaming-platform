---
paths:
  - 'package.json'
  - 'pnpm-workspace.yaml'
  - 'pnpm-lock.yaml'
  - '.pnpmfile.cjs'
  - '.nvmrc'
  - '.github/**'
  - 'wrangler.jsonc'
---

### Toolchain, install and CI

- **Package manager is pnpm 12** (`packageManager` pin). Do not use npm/yarn. `minimumReleaseAge: 0` in `pnpm-workspace.yaml` is deliberate: the project takes every release the day it ships, and pnpm's default 1-day quarantine would hold upgrades back and fail CI's frozen install. Every dependency with an install script must be listed under `allowBuilds`, or the install errors.
- **The toolchain tracks labels, not versions**: CI runs on `ubuntu-latest`, and Node is `lts/*` from `.nvmrc`. When either is about to move, run the Deploy workflow by hand with the next runner image / Node line (`runner`, `node` inputs; untick `upload_secrets`) before the label gets there.
- **`pnpm outdated` can miss most updates** (2026-12-22: it listed 1 of ~20). Check with `npm view <name> version`. `video/` is its own project with its own lockfile: update it too. posthog-js ships AI-agent "skills" and pnpm asks to install them; the workspace file says no.
- **A worktree's `node_modules` and `video/node_modules` are links into the main checkout.** Before changing packages, remove the link itself (`rmdirSync`, not recursive), or the install rewrites main's copy.
- **`wrangler dev` holds `out/` open on Windows**: a rebuild while it runs dies with `EBUSY: rmdir 'out'`. Stop the dev task and kill stray `workerd` processes before `pnpm build:cf`.
- **The probes that need the real player** (`pnpm hop:probe`, `pnpm resume:probe`, `pnpm pause:probe`) run against `pnpm dev` plus `pnpm harness` in `../reely-pro-player`. `pnpm share:probe` writes and deletes one throwaway user. `pnpm relay:canary` runs hourly in CI and opens a `relay-down` issue.

### Probes and Cloudflare reports

```bash
pnpm share:probe        # a real list and profile unfurled through D1, the Worker and wsrv
pnpm account:probe      # account sections when the server is down, then lapsed lists, alerts, import (mocked sign-in)
pnpm hop:probe          # a played stream is never taken from the viewer (real page AND real player)
pnpm stall:probe        # dead stream servers: two automatic moves, explained on screen, nothing saved (pnpm dev only)
pnpm resume:probe       # resume + playback prefs through the real page AND real player
pnpm pause:probe        # click, Space and K pause the film, also while it buffers (real player)
pnpm tap:probe          # main-thread cost of search, menu, Watch Now and server taps on a slowed CPU
pnpm cls:sweep [origin] # nothing jumps on load, scroll, open, Back or refresh (10 pages)
pnpm restyle:sweep      # no tap on any page restyles the whole page, no page animates on the main thread at rest
pnpm relay:canary       # can the Reely Player play? ticket, shell, relay walk to a segment
pnpm cf:cpu [hours]     # production Worker CPU BY ROUTE (Workers Logs)
pnpm cf:cpu:clients     # what a tail page costs for a browser, Bing and Google (controlled, 180 requests)
pnpm cf:alerts          # ensure the 7 Cloudflare email alerts exist (abuse, blocks, SSL, DDoS)
```
