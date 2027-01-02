# The farms that read as growth

## What

Asked PostHog what is bad for people. The first answer was that almost a quarter
of the last 14 days' "people" were not people (933, of whom 718 are left), so
every share in the weekly report was too low. On top of that the report said
search, browse and home "may have broken". None had.

- **Two frozen Chrome builds.** Windows Chrome 146 on 1920x1080: 435 people over
  120 days, through proxies in 62 countries, and not one press. Windows Chrome 154
  on the same screen: 153 since 8 November, and one.
- **The default headless screen**, 800x600, on a UTC, Shanghai or Cairo clock: 131
  people. The Cairo ones were this computer.
- **Our own probes**, 25 more, from the two days before they learned to block
  PostHog.

Without them: 459 people this week against 259 the week before. Most of the new
ones came from Bing straight to a title, so the SHARE who searched or browsed
fell while about as many people did it as before.

`config/bot-fleets.json` is now the one list. The client reads it to stop
sending, and `scripts/lib/posthog.mjs` reads it to drop what was already sent,
from the `{humans}` macro and from every Trends and Funnel tile.

`pnpm posthog:usage` finds the next one: a desktop browser build on one screen
with 12 or more people and no play, click or search is the first line of WHAT TO
DO. An area is called broken only when it also lost people, not just share.

## Mistakes

- **The report ran for five weeks with a farm in it, and nothing asked.** The rule
  "check whether the cohort ever converts" was written down in October. It was a
  sentence for a reader, so it ran when somebody remembered it.
- **I nearly shipped our own probes as a bot rule.** 28 people on Chrome 150 at
  800x600, two days, no clicks: I wrote the client rule and its test before
  looking at the country. All 28 were in Egypt, where nobody else runs this
  repo's probes.
- **The first rule was too narrow.** It asked for the window size too
  (1920x947) and left 88 people of the same farm in, on a 1920x1080 window.
  Group by the fewest properties that still leave nobody real in the group.
- **The first version kept the list twice**, in TypeScript and in HogQL, with a
  test for drift. The older fleets still do. One JSON file needs no such test.

## What worked

- Running the new detector on live data straight away. It found Chrome 154 by
  itself, which no query of mine had.
- Counting people who pressed anything, per build and screen, over 120 days
  before writing a rule, and keeping the sizes where somebody did.

## Rules

- Before acting on a share, look at the count under it. A share falls when more
  people arrive who came for something else.
- A cluster that looks like a farm gets its country and dates read before it gets
  a rule: it may be this desk.
- A new fleet is a row in `config/bot-fleets.json`, then `pnpm posthog:setup`.
