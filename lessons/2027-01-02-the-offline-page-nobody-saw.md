# The offline page nobody saw

## What

- **The offline page never showed.** `public/sw.js` stored `/offline.html`. Workers Static Assets answers that address with a 307 to `/offline`, and a browser refuses a redirected response as the answer to a page load. Offline visitors got Chrome's "This site can't be reached". It stores `/offline` now, which also saves one request on every service worker install (about 1,069 a day). The page carries `noindex`.
- **Bing may crawl every 5 seconds, not 10.** The 10 was set when the sitemap had 48,000 URLs. At 123,448 one pass took 14 days, and Bing had reached 8,185 pages on its busiest day against a ceiling of 8,640. The Worker stood at 32 to 37% of its daily cap; twice the crawl costs about 5% more.
- Hong Kong drama series say "(hkdrama)", as Korean, Chinese and Japanese ones say theirs. `llms.txt` and `llms-full.txt` list the country pages.
- Bing clicks went from about 4 a day (16 to 24 December) to about 23 a day (25 to 31 December), and impressions from about 340 to about 610.

## Mistakes

- **I read a mobile INP p75 of 416 ms as a regression and looked for the commit that caused it.** One slow phone in the UK, under 10 visitor ids, sent 184 of the roughly 310 Android samples since 29 December. Without it Android is at 248 ms over 14 days. Group by device before reading commits.
- I read `/offline.html/` in `pnpm cf:mix` as Worker cost. The report counts every answer without a cache status, and a redirect from the asset layer has none either. The line still pointed at the bug.
- **The first version of the crawl test would have stopped every deploy around 19 January.** It read the live sitemap ledger, which the ratings job grows by about 5,000 titles a day, and `deploy.yml` runs the tests. The reviewer caught it; the test now holds a fixed number.

## What worked

- Asking why a request that should be a static file had no cache status.
- A 40 line server that copies the host's redirect, real Chrome, then killing the server. Blocking requests in DevTools does not reach a service worker's own fetches, and the unit tests had a fake cache that never redirected.

## Rules

- Anything a service worker stores is stored from the address that answers 200, never from one that redirects.
- A test that a deploy waits for never reads data that grows by itself. Write the size a rate was chosen for next to the rate, and look again when the list doubles.
- Before calling a field metric a regression, check how many devices the samples come from.
- Judge the crawl change on 2027-01-16 with Bing's `GetCrawlStats`: above 8,640 pages on some days means the delay was the limit. If `pnpm cf:health` passes 50% of the invocation cap first, put it back to 10.
