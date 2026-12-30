# One phone click un-hid a bot

## What

`rankTrackerQueries` drops the search queries a rank tracker makes: many countries, 99% desktop,
never clicked. It now counts clicks on desktop rows only. In social-media-downloader one real
person tapped "pinterest downloader" on a phone, and 3,024 desktop bot impressions came back to
the top of the "seen, not clicked" list.

## Mistakes

- The first version counted a click from any device as proof of people. The 23 Dec fix met the same
  mistake for impressions and did not look at clicks.

## What worked

- The same test in all three repos: a phone click leaves the query hidden, a desktop click shows it.

## Rules

- Judge a bot on the rows the bot makes. A signal from another device says nothing about it.
- A report shared between repos is fixed in all of them on the same day.
