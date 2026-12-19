# Tail pages name the cast

## What

- Sweep of Reely and the downloader: GitHub 0 issues / PRs / Dependabot / secret alerts, PostHog 0
  open on both, Worker kills 0 of 20,166, eyeball 5xx 0 of 109,775, no crawler blocked, SEO checks
  98/98 and 95/95.
- Search Console, 90 days: 566 of Reely's top 1,000 queries ask for a cast ("cast of madam satan"),
  at an average position of 82. 67 ask for "best movies of <year>". 2 ask where to watch.
- A tail page was titled "Cast, Trailer & Where to Watch" and the Worker's HTML and JSON-LD named
  nobody. `getMediaSummary` now appends `credits` to the request it already makes and keeps ten
  names; the page prints "Cast of <title>", the director, and `actor` / `director` / `creator` in
  the JSON-LD, matching prerendered pages.
- The cast heading says "Cast of <title>" on prerendered pages too. A title too long for the full
  modifier keeps "Cast" instead of "Where to Watch".
- Year pages name their five most voted titles. Only the year used to differ.
- Cost: no extra request. The Godfather, close to the worst case, goes 14 KB to 64 KB and its parse
  0.04 ms to 0.19 ms (Node).
- Rendering crawlers already got the cast from the inlined payload, so the gain there is the
  heading and the title. The HTML change is for crawlers that run no JS, and for the first pass.

## Mistakes

- First read of the local Worker looked like a pass: `/tv-shows/4194` answered 200, but it was an
  old prerendered file. Use an id outside the export (`/movies/9340`, `/tv-shows/2287`).
- A 503 on the tail page and a 500 in dev were a DNS drop on the PC (`ENOTFOUND
  api.themoviedb.org`). Read the server log before the diff.

## Rules

- Group the queries by intent (`seo:gsc --json --days 90`) before calling SEO finished. Every check
  was green while the most searched thing was missing from the HTML.
- Anything a `<title>` promises has to be in the HTML. `seo:verify` now checks the cast.
- Re-check 2027-01-16: position and impressions of "cast" queries against 566 queries, 762
  impressions, position 82.5. No title changes before then.
