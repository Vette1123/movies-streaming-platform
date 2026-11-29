# "Not now" on the security check held for the whole visit

## What

15 people a week hit `403` `api_error`s, all from the Managed Challenge. Over 9
days the check passed 40 times and was dismissed 19 times, by 17 people. Their
event timelines showed three faults in `lib/challenge-hop.ts`:

- "Not now" latched until a reload. "Try again" and every later search then got
  an instant 403. The retry buttons and opening search now call
  `allowCheckAgain()`.
- The dialog opened for requests whose page was gone: the match-night deck on
  `/disclaimer`, a season list on `/`. With nobody on this page waiting, the
  check now ends as `abandoned`: no dialog, no hop.
- Over an open search, Radix puts `pointer-events: none` on `body`, pulls focus
  back, and closes on an outside press. The check could not be ticked. The card
  now sets `pointer-events: auto` and keeps its events from `document`.

Checked in Chrome against a proxy that challenges `/api/*`: search, "Not now",
"Try again", tick, results, with search open throughout.

Also settled, no change:

- The `/api/pro/ticket` 400s are our own relay canary. It posts `{}` with a
  Chrome UA, and all six in a day matched its runs to the minute. Not bucketed
  in `cf:health`: a path bucket would hide real ones.
- The player's `resolve` 502s are "the relay had no stream"; the client frames
  the embed (reely-pro-player, 2026-10-16 lesson).

## Mistakes

- These 403s were read as challenge noise for a week because they are
  `expected: true`. Expected describes the status, not whether the visitor could
  get past it.
- The 22 Nov harness tested the check on a bare page. Most searches happen
  inside a modal, where it did not work.
- The 28 Nov session put the ticket 400s down as "no cause in the data". The
  timestamps against `gh run list` were the cause.
- The test proxy first dropped websocket upgrades, so the dev page never
  hydrated and looked like search being broken.

## What worked

- Printing the 5 events before and 4 after each dismissal, per person.

## Rules

- A "no" the visitor gives must be undone by them asking again.
- A layer mounted outside React must work over an open Radix modal: own
  `pointer-events`, and no events reaching `document`.
- Before calling edge 4xx from a browser UA a visitor, compare its minutes with
  our own scheduled runs.
