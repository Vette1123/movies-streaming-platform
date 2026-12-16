# 2026-12-16 — sweep: a fifth scanner wordlist

## What

Full sweep. Reely is green:

| Check           | Result                    |
| --------------- | ------------------------- |
| test            | 1655/1655                 |
| lint, typecheck | clean                     |
| `seo:verify`    | 71/71                     |
| PostHog         | 0 open                    |
| GitHub          | 0 issues, 0 PRs, CI green |

`cf:health` over 24h showed 0 kills in 17,865 invocations (18% of cap) and 0 eyeball 5xx in 75,824 requests.

All 196 unclassified 4xx came from one new wordlist: Spring actuator (`/actuator/env`, `/configprops`), the Symfony profiler, CI dotfiles (`/.travis.yml`, `/.gitlab-ci.yml`), `/.dockercfg`, `/parameters.yml`, `/config.staging.js`, and editor copies (`/config.php~`). They now have their own bucket, anchored at the root or on the extension.

The three GSC "Server error (5xx)" movie pages (`1273221`, `1301421`, `1458300`) answer 200 to a Googlebot UA. Their last crawls were 06-19, 07-06 and 07-11, so the 5xx state is stale.

## Mistakes

- The 12-14 lesson had already found these three 5xx URLs serving 200, and I traced them again from scratch. Read the last two sweep lessons before chasing a lead.

## Rules

- A wordlist bucket ships with a guard test showing a real route that shares the word (`/movies/actuator`) stays unclassified.
