# The words the pages never said

## What

- `pnpm seo:gaps`: Google's and Bing's searches per page against the words on the live page, listed
  by word (what a template lacks) and by page. 160 pages in about 11 seconds.
- From its first run: title pages built by the Worker and pages of titles not out yet say "release
  date", and every series page says how many episodes there are "in total".
- Epochal-Search (about 8,000 Worker answers a day) and Reflectionbot (1,700 falling to 750) are
  refused in robots.txt and by the WAF. Neither sends a visitor.
- `pnpm cf:mix` names a crawler nobody listed, and leaves out `/cdn-cgi/`, which Cloudflare answers.
- `pnpm seo:pending` takes 54 s for 200 inspections instead of 101, and saves every 25 answers.

## Mistakes

- `cf:mix` had a fixed list of crawler names and called everything else "browser-ish". Epochal-Search
  became one of the largest callers on the site while the report showed it as people. I read that
  report first and believed it, and only found the crawler by printing raw user agents.
- I ran `seo:pending` under a 100 second limit. It writes its ledger at the end, so the kill threw
  away up to 200 inspections that had already been paid for.
- I wrote "reely.space is the official Reely site" into the footer because 277 impressions were for
  that word, then took it out. Those searches already find us at position 1 or 2, and a footer edit
  changes the fingerprint of every page, so IndexNow would be told that all of them changed.
- The gap report was wrong five ways before it was right. I caught two ("concubine" missing on a page
  that says "concubine's", "stars2026"); the reviewer caught the rest: "serie" on a page that says
  "series", one Bing search listed five times because Bing answers per week, and Thai vowels stripped
  as if they were accents. A word report is only as good as its word splitting.
- Saving the ledger every 25 answers made a kill during a save 8 times as likely, and a damaged
  ledger read as an empty one, so the next run would have wiped the history. It is now written beside
  the old file and moved over it, and a damaged file stops the run.

## What worked

- Adding gaps up by word. One page lacking a word is a name; eleven pages lacking "date" is the
  template.
- Leaving the biggest gaps alone. "eng sub", "full movie", "download" and "mydramalist" are searched
  on more pages than "release date", and the pages cannot answer them truthfully, title by title.

## Rules

- A traffic report prints the names it does not know. A catch-all label hides the one that matters.
- A script that spends a daily quota saves as it goes.
- Answer a searched word only when the answer is true on that page.
- Not changed, on purpose: `<title>` text waits for the 2027-01-16 re-check. For that day: Bing users
  type "the rules thai drama", "desire in reverie chinese drama", "cdrama" and the year.
- Left open, on purpose: about 320 requests an hour from `Windows Chrome/154.0.0.0`, down from 2,000.
  Real visitors use that exact browser. If it returns, `STALE_BROWSER_UAS` in
  `scripts/cf-waf-setup.mjs` is the list.
