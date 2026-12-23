# One stray phone impression hid a rank tracker

## What

`pnpm seo:gsc` lists rank trackers apart from the queries people make. It asked for desktop
impressions only, so a single phone impression put a tracker back among the real queries.
social-media-downloader hit it today: 1,169 impressions, no click, one of them on a phone.
`rankTrackerQueries` now asks for 99% desktop.

## Mistakes

- The old test pinned the flaw: it said one phone impression among 200 makes a query a person's.
  It uses ten now, which is what the rule means.

## What worked

- Porting the fix the same day. The page inspection fix found with it was already here.

## Rules

- A filter for bots allows for a stray row. "Only ever" breaks on the first one.
- A report shared between repos is fixed in all of them on the same day.
