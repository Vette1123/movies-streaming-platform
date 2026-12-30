# The same two hundred titles

**Date:** 2026-12-30
**Area:** `lib/push/sweep.ts`, `scripts/cf-health.mjs`, `scripts/lib/alert-sweep.mjs`

## What

- After [the check the list outgrew](2026-12-30-the-check-the-list-outgrew.md), every other fixed
  batch over a growing list was read. The hourly alert sweep had the same fault, in a worse form.
  Nobody was hit: 11 saved titles and 0 alert devices on that day.
- Adopting saved titles was `SELECT DISTINCT item_key ... LIMIT 200`, with nothing to skip the ones
  already adopted. Past 200 saved titles it would have read the same 200 every hour, and title 201
  would never have had an alert or a date in the calendar.
- Four more in the same file:
  - 25 keys the sweep cannot read would have held the front of the queue for good, because they
    were skipped without being stamped.
  - Titles nobody has saved any more kept taking turns.
  - With more than 20 devices to ring, the same 20 were rung every time, and everybody was stamped
    as rung.
  - The audience was bound one value per person. D1 refuses more than 100, so a title with over
    100 followers would have written its alerts and then failed before ringing anyone.
- The review led to one more: saving a title that was already out announced it. A supporter with
  alerts on who saved The Godfather would have read "The Godfather is out". Each
  person is now told only about releases and episodes from the day their save reached the server on.
- `pnpm cf:health` has a new line: how many saved titles waited more than a day for a check. It
  fails on the first one and warns at 60% of the 600 a day the sweep can do.
- The other caps are fine: the ratings job spends about 100 of 1,000 requests a day, says when it
  stops early, and the sitemap build fails out loud at 50,000 addresses.

## Mistakes

- The comment above the query said "bounded by LIMIT" as if that settled it. A LIMIT with no "not
  done yet" condition and no order does not spread the work out. It drops the rest.
- The lesson of the same morning was written about one script. The search for siblings came only
  after the owner asked for it, and it found five in one file.
- "A first sighting stays silent" was already a rule in
  [five supporter features](2026-08-20-five-supporter-features.md). It was applied to the streaming
  alerts it was written for, and not to the release alerts beside them in the same loop.

- My first fix was "say nothing on the first look at a title". The second review broke it twice: a
  film removed and saved again after its release was announced, and one first checked a day after
  its release was missed. What is news depends on the person, so the date they saved it decides.
- The test for ringing an account's devices together passed without the fix, because an index
  happened to group them. It drops that index now.

## What worked

- Running the real SQL on the real migrations in memory (`tests/helpers/sqlite-d1.ts`): nine tests
  red on the old code, each for its own reason.
- `EXPLAIN QUERY PLAN` through the D1 REST API: it checks a writing statement against production
  without writing.

## Rules

- A batch over a list needs three things: skip what is done, take the longest waiting first, and
  stamp everything it looked at, also what it could not use.
- Measure the backlog where somebody already looks (`pnpm cf:health`), from the data and not from
  the job. A job that stopped reports nothing.
- D1's free plan allows 1,000 queries per invocation and counts a `batch()` as one (limits page,
  2026-12-23). The review remembered 50. Read the page before designing around a number.
- Bind a list as one JSON value (`IN (SELECT value FROM json_each(?))`), never one `?` per item.
- When a fault of a new kind is fixed, search for its siblings before the lesson is written.
