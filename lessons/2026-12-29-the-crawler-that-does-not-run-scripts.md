# The crawler that does not run scripts

## What

The day before, series pages started to carry their opening season, and the report
said that Google and Bing could now read it. Google could. Bing could not.

- **The season was JSON inside a `<script>`.** Google runs the page and gets a list.
  In 24 hours bingbot asked for 5,690 title pages, 70 script files and 22 title
  payloads: it runs our scripts on about 1% of what it fetches. Bing sends more
  visitors than Google does.
- **The season is now text as well**, one line per episode with its date
  (`episodeLines` in `lib/seo-facts.ts`). A tail page has it in the Worker's crawler
  block, for the crawlers that read HTML only and for those that already got the
  data. A prerendered page has it beside the Episodes skeleton, where a screen
  reader can read it until the real list replaces it.
- **The season no longer goes through the cache on its way into a tail page.** It was
  stored, then read back as text, for ids that are almost always asked for once.
  Whether that saves CPU is not proven: 7.32 ms on 222 requests before the deploy,
  6.67 on 36 after it.
- **What the text costs is measured** (`pnpm cf:cpu:clients`): 180 rare series, dealt
  at random to three clients and asked for once each. Two runs, 20 minutes apart:
  a browser 2.10 and 1.16 ms, Bing with the episode text 3.14 and 1.42, Google with
  the title and episode data as well 5.48 and 2.52. The order holds; the milliseconds
  halved on the same code.
- **A season over 100 episodes is named too, on prerendered pages**: the first 100
  lines, at most 8 KB. The size limit was set for the data copy, and it had left 131
  of 799 series pages with no episode in their HTML at all.
- **`seo:verify` reads both kinds of page as Bing**, with every script removed.

## Mistakes

- **I reported a result for Bing after checking it for Google.** The check counted
  episodes anywhere in the HTML, scripts included. It passed, and I wrote "Google
  and Bing". Nobody had fetched the page as bingbot and removed the scripts.
- **The CPU rise was not in the first report.** `cf:health` showed the slowest 1%
  going from 12.6 ms to 15.3 ms, and I listed it as something to watch. Splitting
  the numbers by page type and by hour of day took one script and pointed at the
  season the pages had started to carry.
- **I blamed the cache before measuring it.** The pull request says that skipping it
  removes the extra 2-3 ms. The first half hour of traffic did not show that, and a
  comparison across deploys could not: different titles, different hours. The
  controlled run took two minutes and should have come before the change.

## What worked

- Asking Cloudflare which files each crawler requests. A crawler that never asks for
  `/_next/static` does not run the page, whatever its documentation says.
- Dealing the titles to the clients at random and reading the CPU of exactly those
  requests, marked in the user agent.

## Rules

- A claim about a crawler is checked with that crawler's user agent, with the scripts
  taken out unless the logs show that it runs them.
- Data for search goes into the page as text first. A script copy is for the app.
- A CPU cause is measured with a controlled run before it is fixed. Milliseconds are
  compared inside one run, never between two hours or two deploys.
