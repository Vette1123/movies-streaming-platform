# Title pages get prose built from what they already load

## What

- Impressions fell from ~1250/week to ~190 with position improving 68 to 47, and 33 sampled
  title URLs are crawled-not-indexed: a movie or TV page was a TMDB mirror (synopsis plus a
  fact grid).
- `lib/title-prose.ts` writes 3 short paragraphs under the existing "About <title>" heading:
  what it is (year, genres, runtime or seasons/episodes, director or creators), the top three
  billed cast with character names, the TMDB score (only from 50 votes) and franchise or
  series status, then "If you liked X, try" with three links drawn from recommended then
  similar. Templates vary by id. It reads only props the page already has: no TMDB request,
  no new file or route. Titles and JSON-LD untouched.
- Rendered by `DetailsExtraInfoLayout` (shared by both content components) in server HTML.
  Verified in dev: /movies/550 and /tv-shows/1399 carry the prose in the first response.
- Production, same day: /movies/550 (prerendered, `cf-cache-status: HIT`) has it in the HTML.
  Tail id /movies/48311 (Worker fallback) renders it in the browser from sparse data ("4.8 out
  of 10 ... across 92 votes, which makes it poorly received") but NOT in the server HTML: the
  Worker builds its crawler block from the cheap summary, which leaves out credits on purpose.
  Left that way: Googlebot renders and gets the payload inlined, and the no-JS block already
  carries intro, overview, facts and related links. Adding credits to the summary would bring
  back the 98KB append the summary exists to avoid.
- Scripted `fetch()` of tail ids from a page answers 403 (scraper rule, not the 120/10s rate
  limit) and earned the browser a managed challenge that cleared itself. Check tail pages by
  navigating, one at a time.

## Mistakes

- The brief asked for "where to watch" providers. `watch/providers` was removed from the
  detail fetch on purpose (lib/tmdb-append.ts: Reely plays the title; the append is a
  10-20KB country list), so it is not in the prose. Check the append list before promising
  a field.
- "It holds a 8.4": a fixed article before a number. Rephrased to "scores".
- A variant picked by id hid the series end year in one template; the test caught it on the
  first run because the fixture id happened to land on that variant.
- Python `\b` in a heredoc wrote a backspace into a regex; oxlint's no-control-regex caught it.
- `worktree.mjs setup <path>` ignores its argument and uses the cwd; run it from inside the
  worktree.

## What worked

- The "About" heading and `aboutHeading` already existed, so the change was one optional
  `prose` prop through the shared layout instead of a new section.
- The fallback shell shares these components, so sparse data had to be first-class: the
  helper drops any clause whose field is missing (test: `Obscure is a film.`).

## Rules

- Prose for a page is a pure function of the props the page already holds; a new fetch for
  copy is the wrong trade on the free plan.
- A score is printed only with enough votes behind it (`MIN_VOTES`).
- Judge this by impressions and indexed counts over the next 2-4 weeks, not by the diff.
