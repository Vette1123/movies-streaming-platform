# The footer was the jump

A sweep of PostHog, Cloudflare, GitHub, Search Console and Bing. Most of it was clean: 0 open issues, alerts or PRs, 0 kills, 0 5xx, 110 of 110 SEO checks.

## What

- **A series page outside the prerendered set jumped on Back and refresh (CLS 0.92).** While its data loads the page is three screens tall. Restoring a scroll position below that stopped at the footer, and the episodes then pushed the footer away. The footer and the sponsor card are now off the page while the title loads. Measured on the live site with only that rule added: 0.921 to 0.000 on Back, refresh and full Back.
- **Genre hubs have a "New and coming soon" section** and `<h2>` headings, with none of the titles the popular grid opens with. Seven of them were "Crawled - currently not indexed": one sentence, one grid, no headings.
- **A running series names its next episode and the date**, in the page copy and in what the Worker writes for a crawler. The TMDB answer already carried it. Bing's visitors come for series that are airing now.
- **Nine feature pages have breadcrumb structured data**: `/advertise`, `/kodi`, `/match-night`, `/mood`, `/press`, `/reels`, `/start`, `/support`, `/watch-together`.
- **`/person/128154` is back.** Bing was sending people to a 404.
- **A sixth scanner wordlist in `cf-buckets.mjs`** (AI gateways and admin panels), so the unclassified 4xx column shows real misses again.
- **`pnpm tap:probe` measures title pages on the live site.** It sends the CI pass with our own page requests and skips the service worker, which fetched them without it.

## Checked and left alone

- 13 URLs Search Console calls broken are 200, self-canonical and indexable; Google holds old copies.
- `/movies/1823449` and `/movies/1801283` are gone from TMDB, so 404 is right.
- Titles stay frozen to 2027-01-16, and the country hubs are judged from 2027-01-10.
- Slow search taps on Windows (300-600ms) are one Firefox reader: 62 of 74 samples in 45 days. Edge and Chrome there are at 80 and 96ms, p75. Count people before chasing a slow tap.
- The remote branches `worktree-pro-player-egress-block` and `worktree-cpu-check` are out of date: the player gate of 2026-10-30 replaced the first, and the lesson in the second is on main.

## Mistakes

- **I reported the layout sweep as clean when it had been killed.** A 118 s timeout cut it off and the pipe to `tail` hid the exit code. The failing case was in the part that never ran.
- **The first new-titles grid repeated the film right under it** and used 6 columns over the popular grid's 5. The screenshot showed the first, the review the second.
- **`tar` with a `C:` path failed and the red run passed.** It tested the fixed files, so it proved nothing. The old files have to be really in place.
- **I dated the sitemap change 24 December while it was still the 23rd in UTC.** The test for future dates caught it.
- **My live check of the episode dates said 0 of 60, and every answer was the bot check.** I had not printed the status. With the pass, 14 of 24 series name one.

## Rules

- **Never pipe a check into `tail` without keeping its exit code**, and run long sweeps one case at a time on separate ports.
- **A placeholder shorter than the page needs the footer gone, not a taller placeholder.** No height is tall enough for every series.
- **To test a CSS fix on a page only the Worker serves, inject the rule into the live page** and measure both ways.
- **A second list above a list leaves out what the lower one opens with, and shares its columns.**
