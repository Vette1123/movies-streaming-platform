# pnpm scripts

Every script in `package.json`, what it does, and whether it needs secrets.
"Needs secrets" was read from each script's file (including one level of local
imports) — `process.env` reads only; nothing was guessed.

| Script                 | What it does                                                                                 | Needs secrets?       |
| ---------------------- | -------------------------------------------------------------------------------------------- | -------------------- |
| `dev`                  | Starts the Next.js dev server (turbopack)                                                    | none                 |
| `build`                | Production Next.js build                                                                     | none                 |
| `start`                | Serves the production build                                                                  | none                 |
| `lint`                 | oxlint, type-aware, denies warnings                                                          | none                 |
| `format`               | oxfmt writes formatting                                                                      | none                 |
| `format:check`         | oxfmt verifies formatting only                                                               | none                 |
| `imdb:ratings`         | Downloads IMDb's non-commercial ratings dataset and shards it into `.cache/`                 | none                 |
| `people:refresh`       | Refreshes `data/people.json` (per-person pages)                                              | TMDB                 |
| `ratings:refresh`      | Refreshes the committed media-ratings snapshot (RT/Metacritic via OMDb)                      | TMDB + OMDb          |
| `sitemap:ledger`       | Grows `data/sitemap-ledger.json`: `--new-releases`, `--demand`, `--drop-deleted`             | TMDB                 |
| `takedown`             | Disables playback for a title after a copyright notice                                       | TMDB                 |
| `images:check`         | Self-checks the image CDN fallback chain URL shapes                                          | none                 |
| `images:check:live`    | Same as `images:check`, plus fetches each URL live                                           | none                 |
| `images:warm`          | Warms wsrv.nl for the images a page's preloads name (default: homepage)                      | none                 |
| `build:worker`         | Bundles `cloudflare/worker.js` for workerd                                                   | none                 |
| `build:cf`             | Production build: static export + bundled Worker                                             | none                 |
| `kodi:zip`             | Zips the committed Kodi add-on into `public/`                                                | none                 |
| `tv:apk`               | Builds the Android TV app APK into `public/tv/` (needs Android SDK + JDK)                    | TV keystore (CI)     |
| `tv:probe`             | Drives TV mode and the house player with remote keys (needs `pnpm dev` + the player harness) | none                 |
| `kodi:probe`           | E2E probe of the Reely Player paywall + Kodi add-on against a real deployment                | Cloudflare           |
| `preview`              | `build:cf` then `wrangler dev`                                                               | Cloudflare           |
| `deploy`               | Deploys the static export + Worker                                                           | Cloudflare + PostHog |
| `indexnow`             | Submits changed sitemap URLs to IndexNow                                                     | none                 |
| `deploy:full`          | `build:cf` then `deploy`                                                                     | Cloudflare + PostHog |
| `fonts:og`             | Regenerates the OG-font TypeScript module from Google Fonts                                  | none                 |
| `icons:build`          | Pre-renders the static icon files in `public/`                                               | none                 |
| `icons:verify`         | Checks the deployed icon surface                                                             | none                 |
| `apps:icons`           | Copies companion-app launcher icons into `public/apps/`                                      | none                 |
| `seo:verify`           | Checks deployed pages for SEO-crawl issues                                                   | none                 |
| `seo:submit`           | Resubmits the live sitemap to Search Console and Bing                                        | GSC + Bing           |
| `seo:daily`            | The daily search-engine run (submit + pending)                                               | GSC + Bing           |
| `seo:gsc`              | What Google Search shows of the site                                                         | GSC                  |
| `seo:gaps`             | Words people search that the page they are shown never says, by word and by page             | GSC, Bing            |
| `lighthouse`           | Lighthouse median runs with score explanations                                               | none                 |
| `og:build`             | Pre-renders the OG image to `public/opengraph-image.png`                                     | none                 |
| `embed:probe`          | Screens a candidate embed provider (sandboxed iframe)                                        | none                 |
| `d1:migrate`           | Applies D1 migrations locally                                                                | Cloudflare           |
| `d1:migrate:remote`    | Applies D1 migrations to the remote database                                                 | Cloudflare           |
| `d1:seed`              | Seeds the local D1 database (dev data)                                                       | Cloudflare           |
| `d1:seed:owner`        | Seeds the local D1 database (owner data)                                                     | Cloudflare           |
| `d1:seed:owner:remote` | Seeds the remote D1 database (owner data)                                                    | Cloudflare           |
| `waf:apply`            | One-shot Cloudflare WAF setup                                                                | Cloudflare           |
| `dns:harden`           | DNS hardening: CAA records + the three no-email records                                      | Cloudflare           |
| `cf:health`            | Read-only production health check: Worker, errors, crawlers, and whether alerts keep up      | Cloudflare           |
| `cf:cpu`               | Per-route Worker CPU read-out                                                                | Cloudflare           |
| `cf:cpu:clients`       | CPU of a tail page for a browser, Bing and Google                                            | Cloudflare           |
| `cf:mix`               | Worker invocation breakdown by route × user-agent                                            | Cloudflare           |
| `hop:probe`            | Proves a playing stream is never taken from the viewer                                       | none                 |
| `pause:probe`          | Click, Space and K pause the film, also while it buffers                                     | none                 |
| `relay:canary`         | Checks whether the Reely Player can play right now (read-only)                               | none                 |
| `relay:fallback`       | `relay:canary` restricted to the fallback providers                                          | none                 |
| `library:canary`       | Checks whether the own-library media plane can serve (read-only)                             | none                 |
| `dev:stop`             | Stops every local server this checkout started                                               | none                 |
| `posthog:query`        | Runs a HogQL query against the project's PostHog and prints rows                             | PostHog              |
| `posthog:issues`       | The PostHog error-tracking board                                                             | PostHog              |
| `posthog:usage`        | What people actually use                                                                     | PostHog              |
| `posthog:setup`        | Applies dashboards to the live PostHog project                                               | PostHog              |
| `errors:triage`        | Triages the GitHub issues PostHog error tracking files                                       | PostHog              |
| `share:probe`          | E2E probe of the share cards against a real deployment                                       | Cloudflare           |
| `trial:probe`          | E2E probe of the trial refund against a real deployment                                      | Cloudflare           |
| `account:probe`        | Account sections while the server is down, then lapsed lists, alerts and import (`pnpm dev`) | none                 |
| `search:probe`         | Proves the search palette results scroll on a phone                                          | none                 |
| `tap:probe`            | Main-thread cost of the taps phones report as slow, server switcher included                 | none                 |
| `restyle:sweep`        | Presses every control: no tap restyles the page, no page restyles at rest                    | none                 |
| `cls:probe`            | Measures layout shifts on a phone viewport                                                   | none                 |
| `cls:sweep`            | Load, scroll, open, Back, refresh on 10 pages: nothing moves over 0.1                        | none                 |
| `shots`                | Screenshots pages for UI review                                                              | none                 |
| `vt:probe`             | Proves the details crossfade never leaks an unhandled rejection                              | none                 |
| `resume:probe`         | Proves "continue watching" survives the round trip                                           | none                 |
| `pro`                  | Grants (or revokes) a supporter grant to an address                                          | Cloudflare           |
| `sponsor:stats`        | 30-day audience numbers for sponsors, from PostHog                                           | PostHog              |
| `sponsors:expire`      | Removes expired paid mentions from the README                                                | none                 |
| `test`                 | Vitest                                                                                       | none                 |
| `typecheck`            | `tsc --noEmit` on TypeScript 7                                                               | none                 |
| `test:watch`           | Vitest watch mode                                                                            | none                 |
| `test:coverage`        | Per-file coverage over `lib/`, `hooks/` and `services/`                                      | none                 |
| `stall:probe`          | Drives a visit whose stream servers do not answer, against `pnpm dev`                        | none                 |
| `stream:chain`         | Checks whether a stalled viewer is hopped to a different provider                            | none                 |
| `stream:order`         | Reorders the stream slots                                                                    | none                 |
| `cf:alerts`            | Cloudflare notification policies                                                             | Cloudflare           |
| `seo:pending`          | Not indexed by Google + the Request Indexing picks: sections, then by Bing impressions       | GSC (+ Bing)         |
| `oss:stats`            | Repo standing vs the Claude-for-Open-Source criteria                                         | gh CLI login         |
