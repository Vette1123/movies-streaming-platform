# The episodes Google never saw

## What

A full sweep. The Worker, the error board, CI, the live SEO checks, Search Console
and Bing were all clean, so the find came from reading one PostHog number next to
`robots.txt`.

A series page asks `/api/season-details` for its episodes after it opens. Two
walls stood in front of that request:

- `robots.txt` disallows `/api/`, and the season list was not one of the
  exceptions. A crawler that renders the page may not fetch it.
- The WAF gates it. Since 2026-12-26 a visitor from a search result is let into the
  page and holds no pass, so the list answered 403. In 7 days, 15 people on series
  pages (about 1 in 9) got "Try again" where the episodes belong.

Now the season a page opens on travels in the page:

- **Prerendered pages carry it for everybody** (`components/inline-payload.tsx`), so
  opening one asks for nothing.
- **Tail pages carry it for crawlers that render and for search visitors**, as they
  already did for the title's own data.
- **A season over 100 episodes stays with the API**, decided from the title's
  details before TMDB is asked.
- **Series have their own `lastmod`**, `SERIES_PAGES_CHANGED_AT`. Films did not
  change, and saying they did teaches Google to ignore the date.

Also checked: three of five list pull requests from August are merged. One was
declined, for reasons now at the top of the status section in
`docs/marketing/launch-kit.md`.

## Mistakes

- **The 26 December lesson had the rule, and the fix stopped at half of it.** "List
  every request the page behind the gate makes": the season list was on that list,
  and got a quieter failure instead of its data.
- **The first version made one page 3.7 MB.** TMDB files a daily soap's 2,749
  episodes as season 1. Unit tests, typecheck and a browser run on two ordinary
  shows were all green. Measuring all 733 exported pages found it.
- **The first version also wrote the list twice.** A `<script>` rendered by a server
  component is in the HTML and again in React's stream.
- **Data that arrives sooner changed what "previous" means.** Somebody who had
  stopped in season 3 saw season 1's cards under the "Season 3" tab, with
  "Continue" on S1E2, until season 3 loaded: the list keeps the previous season
  while the next one loads, and season 1 used to arrive too late to be one. Every
  check here ran as a first-time visitor. The finish reviewer replayed a returning
  one (`tests/season-jump.test.ts`).
- **I reported main's tests as passing from an exit code that belonged to `tail`.**
  A command piped into `tail` exits with `tail`'s code. Read the "Tests N passed"
  line.
- **A list pull request said Reely has no paid tier.** `/support` sells one, and the
  maintainer said so in public.

## What worked

- Blocking `/api/season-details` in a real browser, which is what `robots.txt` does
  to Google, and looking at what the page still shows.
- One script over every exported page that prints the median, the 99th percentile
  and the largest.

## Rules

- Anything a page loads by itself is checked against `robots.txt` and the WAF
  before it is called visible to Google.
- Data that goes into a page gets a size limit, measured on the largest title and
  not on a famous one.
- When data starts arriving earlier, replay the page as a returning visitor, with
  the slow request held back.
- Re-check on 2027-01-09, with the search-visitor check: `security_check` ending
  "failed / unasked" on `/tv-shows/:id` should be near zero, and `pnpm cf:health`
  should still show 0 kills.
