# `--help` applied the live config

## What

- `scripts/cf-waf-setup.mjs` ignored its arguments, so asking it for `--help` ran the whole setup against the live zone. It now refuses any argument before the first request, pinned by `tests/waf-setup-args.test.ts`.
- `security_check` events filed a visible hop as `ok`, though a hop only means the page is leaving for the check. `passResult` in `lib/challenge-hop.ts` now claims nothing for a hop.
- `cf:health` left 839 404s unclassified, 787 of them on `/person/<id>` in one minute. They were our own deploy: `planIndexNow` compared every built page with its live copy before the upload, including the 170 sampled people whose pages that same deploy was adding. A page missing from the live sitemap is no longer fetched, pinned by `tests/indexnow-new-pages.test.ts`.

## Mistakes

- Ran an apply script to read its usage. Nothing changed: all five rulesets kept their earlier dates, and only the HSTS setting was saved again with the same value. That was luck, because `main` matched the live zone.
- Called those 404s a scraper counting through ids, and shipped a bucket for it (#348). All 787 were listed people, the client was the deploy runner, and its user agent is the one in `scripts/lib/site-headers.mjs`. The bucket is gone.
- The new test passed here and failed in CI: the script reads a secret from `.env.local` while it loads, and CI has none.
- Merged that red PR. The merge ran after `gh pr checks | tail`, and a pipe reports the exit code of `tail`, not of the check.

## Rules

- Read a script's source for its options. Never run an apply script to find out what it does.
- A script that writes to production refuses arguments it does not know.
- Do not count a redirect as a pass. Count the result.
- Run a test that starts a script once with `.env.local` moved away.
- Never gate a merge on a piped command. Run the check bare, or set `pipefail`.
- Before calling traffic a bot, check its client address, its minute and its user agent against our own scripts and deploys.
