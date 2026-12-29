# Ids that look like links

## What

`cf:health` left a few 404s unclassified: `/m/02nnrn`, `/en/curb_your_enthusiasm`.
They were Freebase ids, and they came from us.

- **Every series page carried TMDB's whole `external_ids` block in its data.** The site
  reads one field of it, `imdb_id`. Beside it sit `freebase_mid: "/m/02yylz"` and
  `freebase_id: "/en/lost"`, which look like paths, and Googlebot asked for them as pages:
  58 of its 102 404s in 24 hours.
- **`services/series.ts` now keeps the IMDb id only**, in the one function that every
  page, the Worker and the build read a series through. `tests/media-payload.test.ts`
  pins it, and `seo:verify` checks a prerendered and a tail page live.
- **`cf:health` files the old requests by name.** Google retries a 404 for weeks. A count
  that does not fall means the ids are back.
- Another 35 of the 102 were bare poster paths (`/dKkVk….jpg`), read out of the same
  data. The page needs those to draw its pictures, so they stay.
- **The same block hid a second gap.** Series pages built on request named TMDB and no
  IMDb entry in their JSON-LD, because the summary behind them never asked for the id.
  It now comes in the same TMDB request (`services/media-summary.ts`), and `seo:verify`
  checks both kinds of page.

## Mistakes

- **The first investigation cleared us, and it was wrong.** On 2026-09-19 the same 404s
  were 387 of Google's 1,000 examples. That check read every `href`, `src`, canonical and
  JSON-LD url, found no Freebase id, and wrote "they are not ours". Nobody searched the
  page for the id itself. Two later lessons repeated the conclusion.
- **A test then kept the path as "a real route"**, so from 7 December it sat in the
  unclassified column with no cause written beside it.
- **A test pinned the missing IMDb id as present.** `tests/seo-finish.test.ts` looks for
  the text `imdbId: details.imdb_id` in the Worker. The line was there; for a series the
  value was always undefined, and a comment in the summary even said so.

## What worked

- Asking TMDB whose ids they were. 58 of the 59 paths belonged to series, none to a film
  or a person, and the pages of all 24 series sampled held the exact id.
- Checking after the deploy that the one id worth keeping was still on the page. That is
  how the IMDb gap turned up.

## Rules

- A crawler finds URLs in any string of the page, scripts included. "Not ours" is proven
  by searching the whole HTML for the exact path.
- Page data carries the fields the page reads, never a block TMDB happened to send.
- A test that searches source text proves a line exists, not that it has a value. Pair it
  with one that reads the output.
