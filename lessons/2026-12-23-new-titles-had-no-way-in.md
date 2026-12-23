# New titles had no way in

## What

- **Search visitors come for new Asian series, and the site did not list them.** 80 of the 89 titles that brought Bing visitors since 15 September came out after July 2026, mostly Chinese and Thai. The sitemap only held what a worldwide popular list links to, so 17 of 36 current Thai series, 30 of 80 Chinese ones and 49 of 53 Thai films were missing.
- `pnpm sitemap:ledger --new-releases` asks TMDB per country for titles out in the last 60 days or due in the next 30, and adds the ones with a synopsis and a poster. First run: 1,427 new titles in 12 seconds. It runs daily in `ratings.yml`.
- **42 country hubs** (`/movies/country/japan`, `/tv-shows/country/thailand`): new titles first, then the most popular. Title pages link to them from "Original Country", which used to read "TH". "Original Language" is spelled out too.
- **`/people` was 2,960 KB and Google reads the first 2 MB.** The first 360 people keep a portrait, the other 1,198 are an A to Z list. 1,237 KB on the dev server, everybody still linked. `pnpm seo:verify` now fails on a page over 2 MB.
- A title that fills 70 characters by itself drops " | Reely" instead of being cut by Google.
- `pnpm seo:pending` inspects six URLs at a time: 18 took 30 seconds, where 60 one by one took about seven minutes. The answers are saved before any error is thrown.
- The Bing report said "5xx 35" every day as if it were news. It is a running list of URLs, down from 37 in three weeks, and the line now says so.

## Mistakes

- **The new hubs would have shipped behind the bot challenge.** The firewall treats every `/movies/*` and `/tv-shows/*` path as a Worker page unless its prefix is on a list, and I had only planned a change to the rate-limit rule, which did not need one. Found by reading the rule before editing it. The list is now tested against the route folders.
- All 21 country chips went on `/movies` and `/tv-shows`, above the posters, while the year row beside them stops at 8. The independent review caught it.
- Two frozen tabs looked like a loop in `/tv-shows`. It was the test suite using the CPU while the browser check ran. Counting requests and nodes over three seconds settled it.
- This file first said 19 of 36 and 50 of 80: the script prints how many are missing and I read it as how many were there.
- **The 42 hubs went live with descriptions of about 105 characters**, under this site's 150 to 160. I wrote the sentence in the page instead of using `lib/seo-description.ts`, which fits every other hub to that length. `pnpm seo:verify` caught it only after the deploy. `tests/country-hubs.test.ts` now checks the metadata of every hub.
- A failing test run was reported as a success: the command ended in `| tail`, and the exit code was tail's. The failure was `router-cache.test.ts`, which loaded all of Next inside a test with a 5 second limit and took 9.6 seconds on a busy machine. The import now sits at the top of the file, outside the limit.

## What worked

- Asking which titles bring people in, and when those came out, before writing any page.
- Counting the gap against TMDB per country. "Submit more pages" became a list with numbers.

## Rules

- A new page template takes its meta description from `lib/seo-description.ts` and gets a length test in the same commit.
- A new static folder under `/movies` or `/tv-shows` needs its prefix in `STATIC_HUB_PREFIXES`.
- Import a heavy module at the top of a test file, never inside the test. Read a piped suite's own "exit" line.
- A page that lists a growing set needs a size limit, not only a design.
- Judge the hubs and the new titles by Bing clicks and `seo:pending` from 2027-01-10 on. Nothing is measurable in the first two weeks.
