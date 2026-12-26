# The deploy that read its own site

## What

Of a 7-minute deploy, 106 s printed nothing. That was `planIndexNow()`: to tell Bing which pages
changed, it downloaded every live page the build also holds, six at a time, four times a day and
on every push. Each build now publishes its page fingerprints as `indexnow-pages.json`, and the
next deploy reads that one file. When it is missing, or was made by another version of
`scripts/lib/indexnow.mjs`, the pages are read as before.

## Mistakes

- The gap sat between two lines of `wrangler` output, so the first guess was wrangler hashing
  17,000 files. The step before it was ours and had no log line.
- The change was pushed formatted by `npx prettier`, which this repo does not use: every quote and
  semicolon of two files flipped. The formatter is `pnpm format` (oxfmt).

## What worked

Sorting the job log by the time between two lines, then reading the code between them.

## Rules

- To compare with the last deploy, publish the answer with that deploy. Do not crawl it back.
- A change to the fingerprint code makes one slow deploy (every page is read once), then none.
