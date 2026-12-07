# Sweep, 6 Dec: a 5xx verdict was never re-requested

## What

Sweep: test 1482/1482, lint, seo:verify 71/71, PostHog 0 open, GitHub 0 open, Worker kills
0 of 118,092 over 72 h, crawler 403/5xx 0 over 72 h, eyeball 5xx 10 of 397,458.

`seo:pending` held two title pages at "Server error (5xx)" (`/movies/1273221` inspected
2026-12-03, `/movies/1301421` 2026-12-05). Both serve 200 to a Googlebot UA today (~0.9 s,
~420 KB), so the verdicts were a passing TMDB outage. `REQUESTABLE` only knew unknown,
discovered and crawled, so these two were never offered for Request Indexing and would wait
for Google's own slow retry. "Server error" is now requestable and ranks first in the picks.
Same change in social-media-downloader (the file is shared).

Also checked, no fault: the `https://reely.space/...` rows in Search Console are old apex
URLs; the apex 301s to www today.

## Mistakes

- None in the fix. The gap came from the 2026-11-23 design treating every non-listed state as
  "Google decided from the page"; a 5xx is Google failing to fetch, not a decision.

## What worked

- Checking the 5xx pages with a Googlebot UA (a browser UA from curl gets the WAF's 403,
  which would have looked like the fault).
- cf:health 72 instead of the default 24 h, to cover the inspection dates.

## Rules

- A coverage state that means "fetch failed" is requestable once the page answers 200.
