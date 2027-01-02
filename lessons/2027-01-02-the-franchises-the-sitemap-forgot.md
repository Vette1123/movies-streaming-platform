# The franchises the sitemap forgot

## What

- Franchises joined `data/sitemap-ledger.json`, next to movies and series. Once the sitemap has
  listed one, or a search engine has shown it, it stays listed until TMDB deletes it.
- `/collections` lists the same set as `core.xml`: 353 on 2027-01-02, up from 182. The extra pages
  are written by the Worker, so they cost no files against the 20,000 cap. The page is 1.2 MB of
  HTML at that size. Google reads 2 MB, so it has to be split before about 600 franchises.
- Before, both were rebuilt on every deploy from the films in today's popular lists. Google had
  shown people 160 franchise pages that were in no sitemap and had no link from the index.
- The daily Ratings job already ran the ledger script, so new and deleted franchises need no new job.

## Mistakes

- I shipped `/collections` this morning as the page that links every franchise, and it read a list
  that moves. It was 186 franchises at noon and 182 in the evening. The rule was already written
  down twice, in `lib/sitemap-sections.ts` for titles and in `app-layout.md` for people.
- The check that the live page was right compared the page with the sitemap. Both read the same
  moving list, so they agreed while both forgot the same pages. Only Google's list of pages it had
  shown could disagree.
- The ledger refuses a TMDB export that lacks over 1% of its ids. That was written for 77,000
  movies. For 352 franchises 1% is 3, so an ordinary month of deletions would have turned the daily
  job red.

## What worked

- Seeding from four places (the live sitemap, Google, Bing, our inspection log) and asking TMDB about
  each one. Two of 354 were deleted.
- Running the real daily command on live data before the merge and comparing the file before and after.

## Rules

- A new kind of page joins the ledger on the day it joins the sitemap.
- Check a list against a source that does not share its input.
- A limit given as a share needs a floor before a small set uses it.
