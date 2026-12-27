# Pictures Google may not fetch (2026-12-27)

## What

Every check was green again (110/110 live SEO checks, 0 kills, PostHog board
empty). Two things were broken where no check looked.

- **Every poster was on a host that bars crawlers.** wsrv.nl's robots.txt ends
  `User-agent: *` / `Disallow: /*?*`, and it has no group for Googlebot, Bingbot,
  Twitterbot or Facebook. The `<img src>` and the og:image of every title and
  person page were wsrv URLs. `crawlerSrc` in `lib/tmdbConfig.ts` now puts
  TMDB's own URL in `src`; browsers read `srcset`, which stays on wsrv.
- **Bing's most clicked page had been a 404.** TMDB deleted a film and filed it
  again as a series. `public/_redirects` sends the old URL to the new one, and
  `pnpm seo:daily` now fetches every page with 5 or more Bing clicks in 30 days
  and fails on one that answers 404 or 410.
- `/tv` is open to search: it was `noindex` with no reason on record, while the
  footer linked to it. `/kodi` stays `noindex`, on purpose.
- With wsrv blocked, every picture a visitor can reach on home still loads, as before.
- 12 patch updates (Radix, React Query).

## Mistakes

- **The image audit asked "does it load?", never "may a crawler load it?"** The
  sitemap and JSON-LD had been moved to TMDB for this very reason, and the two
  places Google reads first, `src` and og:image, were left behind.
- **The ledger already knew the page was dead and told nobody.** Its probe drops a
  gone title from the sitemap, which is right for one nobody visits and silent
  about one people click.
- **My first `/tv` sentence promised "play the whole catalogue".** The catalogue
  lists titles that are not out yet. The finish reviewer caught it, not me.
- **I nearly moved a streaming server on a week of data.** `vidfast.vc` showed 38%
  faults in 37 loads. Over 28 days, counted by what the viewer did next, 11% left
  it within 5 minutes after a fault elsewhere, against 36-71% for the other four.
- **I published a gain that was not there.** The commit and PR #373 first said home
  showed 78 of 78 pictures with wsrv blocked, against 42 before. The 78 came from
  the dev server and the 42 from the live site. After the deploy the live site
  still said 42: the other 36 are lazy posters off to the right of a rail, which
  the browser had not asked for yet.
- A probe reported 24 broken pictures on home with wsrv blocked. It had read the
  page in the middle of its retries; sampled over 20 seconds, none stayed broken.

## What worked

- Counting requests per host in a real browser: 0 to TMDB on seven pages, on
  desktop and phone, so visitors pay nothing for the crawler's URL.
- Running the new daily check against the live site before the fix shipped. It
  named the one dead page and nothing else.

## Rules

- **A picture meant for search is on a host whose robots.txt allows it.** Read that
  file when adding an image host. `pnpm seo:verify` fails on a wsrv `src`.
- **An `<img>` with a TMDB `src` needs a wsrv `srcset` or `<source>`**, or visitors
  download the unresized file.
- **Compare before and after on the same server**, dev with dev or live with live.
- **Judge a streaming server by what people do after it, over 28 days.** The fault
  rate alone counts the hard titles against whichever server is tried second.

## Known limit, closed the same day

The share cards composed on request (lists, profiles, match night) were still on
wsrv. They now come from `/api/og/card.jpg` on our own host: see
[2026-12-27-things-that-arrive-late.md](2026-12-27-things-that-arrive-late.md).
