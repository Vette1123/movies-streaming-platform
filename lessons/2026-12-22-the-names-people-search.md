# The names people search, and 200KB nobody read (2026-12-22)

## What

- Every title page now prints the other names it is searched by, and carries
  them as `alternateName`: `lib/alternate-titles.ts` picks at most six from TMDB's
  `alternative_titles`, appended to the request the page already makes.
- Tail pages link their cast to the 1,558 person pages. The Worker gets the ids
  only, inlined by `scripts/build-worker.mjs`.
- A person's JSON-LD names them on TMDB and IMDb (`sameAs`) and by their other
  names.
- `/api/media/movie/27205` went from 221KB to 22KB. The services had returned
  the full cast and crew since 2026-10-22; the page prints directors, writers
  and producers. The tail page now shows that crew too, which it never did.

## Mistakes

- The 221KB was ours and two months old. `trimCredits` carries a long comment
  about keeping this payload small, and the full arrays were added right beside
  it "for link resolution", in the same return statement. Nothing measured the
  payload, so nothing failed.
- The first market order trusted the country code. TMDB files Welsh under GB,
  Galician under ES and an editor's own literal translation as type
  `translate`. The test fixture was invented and passed; the real answer for
  Inception opened with "Dechreuad y Creu". Look at live rows before writing the
  fixture.
- Names were joined with commas, and titles hold commas: "Il buono, il brutto,
  il cattivo, O Bom, o Mau e o Feio". A second reader opening one more page
  found it; I had only opened Inception.
- `seo:pending` was first run with a two minute limit and killed. It needs about
  seven minutes.

## What worked

- Running the real Worker locally without a build: copy `media-fallback.html`,
  `404.html` and `sw.js` from the main checkout's `out/`, run
  `scripts/build-worker.mjs`, then `wrangler dev`. It served real tail pages in
  seconds.
- The index report's 5xx, "noindex" and duplicate rows were all crawls from
  April to October. Fetching the 13 URLs settled it: 200, `index, follow`, own
  canonical.

## Rules

- A field added to `populateMovieDetailsPage` or `populateSeriesDetailsPageData`
  is a field the Worker serializes for every tail view. `tests/media-payload.test.ts`
  holds the size.
- Before acting on a GSC state, read its `crawled` date in
  `scripts/seo-pending-ledger.json`.
