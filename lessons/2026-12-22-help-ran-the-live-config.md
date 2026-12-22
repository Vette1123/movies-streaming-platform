# `--help` applied the live config

## What

- `scripts/cf-waf-setup.mjs` ignored its arguments, so asking it for `--help` ran the whole setup against the live zone. It now refuses any argument before the first request, pinned by `tests/waf-setup-args.test.ts`.
- `security_check` events filed a visible hop as `ok`, though a hop only means the page is leaving for the check. `passResult` in `lib/challenge-hop.ts` now claims nothing for a hop.
- `cf:health` left 839 404s unclassified. 787 were `/person/<id>` from one scraper in one hour, counting through ids that have no page. They have a bucket now. An id that is in `data/people.json` still shows up as unclassified, because that page should exist.

## Mistakes

- Ran an apply script to read its usage. Nothing changed: all five rulesets kept their earlier dates, and only the HSTS setting was saved again with the same value. That was luck, because `main` matched the live zone.
- A test used an arbitrary person id as its example of a real page, and nobody had noticed the page does not exist. An example of "real" should come from the data file.
- The new test passed here and failed in CI: the script reads a secret from `.env.local` while it loads, and CI has none.
- Merged that red PR. The merge ran after `gh pr checks | tail`, and a pipe reports the exit code of `tail`, not of the check.

## Rules

- Read a script's source for its options. Never run an apply script to find out what it does.
- A script that writes to production refuses arguments it does not know.
- Do not count a redirect as a pass. Count the result.
- Run a test that starts a script once with `.env.local` moved away.
- Never gate a merge on a piped command. Run the check bare, or set `pipefail`.
