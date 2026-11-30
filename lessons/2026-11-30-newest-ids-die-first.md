# The newest ids die first, and the sitemap check reached them last

## What

- `/movies/1823449` was in the sitemap and answered 404: TMDB deleted it. The daily ledger probe
  walks ids in order and stood at #19,500; this one is #45,451, about 17 days away.
- `--probe` now also asks about the newest 1,500 ids of each type every day (`newestProbe`).
  First run: 14 deleted titles (11 movies, 3 series) left the ledger.
- Submitted 10 pending Reely URLs to Bing (all answered 200 first). Merged #267.
- Green: cf:health, posthog:issues (0 open), seo:verify 71/71, relay:canary. GSC: no manual
  action, no security issue. Bing: 0 crawl issues.

## Mistakes

- Read a run of Bing GetUrlInfo throttle errors as missing pages at first. One key serves this
  site and the downloader; it throttles after about 11 calls.

## What worked

- The `gone` list itself: every movie in it was above id 1,640,000, which says where to look.

## Rules

- A rotating check over a sorted list needs a fixed slice wherever failures cluster.
- Titles stay frozen until the 2026-12-01 core-update re-check.
