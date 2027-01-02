# The new page at the back of the queue

## What

- `rankUrls` in `scripts/lib/seo-pending.mjs` puts top-level pages (home and sections, 18 today)
  before the pages Bing shows people. It ranked purely by Bing impressions first, and a page
  published today has none.
- `/collections` went from 146th to 6th in line for a Request Indexing. The daily task sends 2 for
  Reely, so that is 3 days instead of about 73. `/watch-together`, also unknown to Google, moved up
  with it.

## Mistakes

- I shipped `/collections` with links from every page and called the indexing side finished. The job
  that asks Google for pages is a second way in, and I had not looked at where it put the new one.
- My first number was wrong. I asked `toInspect` for an unlimited batch to read a position, and it
  answered 504: half of any batch goes to re-checks, so without a limit all of them come first. I
  wrote that number into the code comment. At the real 200 a day the page was inspected the next day
  under either order. The queue that was long was the request queue, which I had not measured.
- The first new test checked inspections, the queue that was never slow. The reviewer caught it; the
  test now runs the ranking into `picks`, with a server error still going first.

## What worked

- Running the fix against the live data after the test passed. The test was green and the number had
  not moved, which is what showed that the number was the wrong one.
- Playing the next day's batch with the old and the new file side by side.

## Rules

- Measure a queue with the arguments the job uses, never with a limit that empties it.
- After adding a section page, check where `pnpm seo:pending` puts it.
