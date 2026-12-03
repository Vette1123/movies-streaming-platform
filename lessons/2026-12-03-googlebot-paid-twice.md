# Sweep, 3 Dec: Googlebot paid twice per tail page, and Deploy was red since 07:10

## What

- **Deploy failed on every run since 07:10.** `2f21e12` (written by masareef-app's
  `pnpm icons:sync`) made `public/promo/masareef.png` a 13,434-byte RGBA PNG;
  `tests/app-promo.test.ts` caps it at 10 KB, and Deploy runs the tests first. Re-encoded
  as a palette PNG: 4,041 bytes, mean drift 0.73 from the source icon, which is inside
  what masareef's own `icons:test` accepts (its WebP copies sit at 1.79).
- **Worker invocations: 119,719/day, 120% of the free cap** (yesterday 51,645). Cloudflare
  GraphQL by user agent: Googlebot was ~35k of 41k `/api/media/` and ~31k of 47k `/movies/`.
  It renders every tail page, and the render fetched `/api/media/<type>/<id>`, so one crawl
  was two invocations. Now the Worker inlines that payload for crawlers that render
  (`lib/inline-payload.ts`: Googlebot, Claude-SearchBot, meta-webindexer, Applebot,
  OAI-SearchBot) from the same cache entry `/api/media` uses, read as text with no parse.
  The shell reads it before fetching. Browsers and the crawlers that never run JS keep the
  old path. About 41k invocations a day saved.
- Everything else was green: PostHog 0 open, GitHub 0 issues, seo:verify 71/71, lint,
  typecheck, 0 Worker kills, 0 search-crawler blocks.
- GSC ledger: `/movies/1170608` "noindex" was last crawled 2026-08-28 (before the
  31 Aug shell fix), `/movies/1273221` "5xx" on 2026-06-19 (OpenNext era). Both stale. A
  recrawl clears them; no code change needed.

## Mistakes

- **The first inline build shipped the generic `<title>` to the one client it was for.**
  With the data already in hand, `useServedMetadata` wrote the head before Next's
  metadata outlet committed, and Next's generic title and a second og:title/description
  landed on top. The browser path only worked because its fetch was slower than Next.
  Only checking the head in workerd caught it; the tests and the curl of the HTML were
  green. Fixed in the shared hook (a head MutationObserver that re-applies when stale,
  `headIsStale`), not in the caller.
- Lost ~10 minutes to a stale page. The site's service worker served the previous
  build's HTML (navigation `transferSize: 0`), and a hand-placed file in `out/` did not
  reach wrangler's asset manifest after a restart. Check `transferSize` first, and serve
  a hand-made variant from a plain static server.
- `gh pr create --fill` on a two-commit branch titles the PR with the branch name, so the
  squash landed on main as "worktree sweep 2026 12 03 (#273)", without a type. Pass
  `--title "fix(…): …"` whenever the branch has more than one commit.

## What worked

- Grouping `/api/media/` and `/movies/` by `userAgent` in `httpRequestsAdaptiveGroups`
  named the cause in one query. `clientAsn`/`clientRefererHost` are not available on this
  plan's zone.
- Reading the cached `/api/media` Response as text and inlining it: no JSON parse on a
  hit, one cache entry for both routes.

## Rules

- A tail-page change that alters WHEN data arrives is verified by reading the head after
  render, in workerd, on that path. A fast data path races Next's metadata.
- An icon synced from another repo still has to fit this repo's size test: palette PNG.
