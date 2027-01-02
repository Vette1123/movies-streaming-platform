# The franchises nothing linked to

## What

- **Franchise pages had almost no way in.** Ten live pages of different kinds were sampled and none linked to a `/collection/<id>`. Only the banner on a franchise's own films and the sitemap did. Google had crawled 35 of the 57 it inspected and indexed none of those 35.
- **`/collections` lists every franchise the build bakes**, most popular first, with how many movies and which years. The footer, every franchise page and its breadcrumb link to it, on baked pages and on the ones the Worker writes.
- Both routes read `getFranchiseParams` (`services/franchises.ts`), so the index lists the pages the build makes. `/people` and `/collections` draw the same `HubTile`.
- Franchise pages got their own `<lastmod>` day, because their text and links changed and nobody else's did.
- **Android taps: measured, nothing changed.** The homepage looked worst (p75 698ms), but the same taps cost the same there and on a title page in the lab (search 272 and 272ms, menu 200 and 184). People open search and the menu more on the homepage. Since the 30 December search fix there are 13 menu and search taps from real phones, and the slow ones have no cause in common.

## Mistakes

- The facts line was one string, "6 movies, 2012–2027". On a 390px phone it broke inside the years, and under an Arabic name it read "movies, 1954–1959 2". All the widths passed the overflow check: nothing was too wide, it was only wrong. Looking at the picture found it.
- Copied the structured data from `/people`, and with it a bug: its image links went to the image proxy, whose robots.txt keeps Google out. The reviewer found it. `tests/crawler-images.test.ts` now covers both pages.
- Wrote "with its rating and cast" in the description because the franchise pages' own intro says so. Those pages show the year and the rating, no cast. Both texts are corrected.
- Shipped two failures that only `pnpm seo:verify` on the live site could see: a description of 144 characters against a floor of 150, and a check that knew one shared day for films and franchises. The second is the same slip as 2026-12-28, when series got their own day. Both rules are unit tests now, and adding a date without adding its kind fails one.

## What worked

- A throwaway route with the worst names TMDB can hold (a 52-letter word, Arabic, Thai, no poster, no films), shot at 320, 390 and 1440.
- Running the same tap on two pages before believing that one page is slow.

## Rules

- A page type that only the sitemap links to needs an index page. Check with a sample of live pages, not by reading the code.
- A count and a date range are two values. Keep them apart until the component draws them, and wrap them in `<bdi>` beside a name that can be Arabic.
- A new hub page: run its description through the 150 to 160 range before the deploy, not after.
- Before copying a page as a pattern, hold it against the rules the repo has gained since it was written.
- "Nothing overflows" is not "it reads right". Open the screenshots.
- Judge franchise indexing on 2027-01-16, with the titles. Judge Android taps again only when there are 50 or more menu and search events after 2026-12-30.
