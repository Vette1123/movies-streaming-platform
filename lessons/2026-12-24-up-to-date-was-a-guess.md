# "Up to date" was a guess

## What

Sync, lists, alerts and import each reported success without checking it.

- **Sync lost rows.** Only the first 500 changes (or 256 KB) of a push were kept
  while the device marked all of them sent. An edit made offline and pushed late
  never reached a device that had pulled in between, because pulls went by the
  time of the edit. A pull over 2,000 rows skipped the rest. A browser out of
  room dropped rows, and the next sync read the missing ones as deletes. Rows
  now carry the server's own arrival time (`received_at`, migration 0020) and
  both sides page until nothing is left.
- **One show was two history rows** when two devices were on different episodes:
  the row key holds the episode. `newestPerTitle` keeps the one played last.
- **Film 1399 and series 1399 were one title** to ratings, the watchlist, hidden
  titles and history, which all compared the number alone. `titleKey` is type
  and id.
- **A lapsed supporter could not take a public list down.** The page stayed up
  and every request about it answered 402. Seeing, unpublishing and deleting are
  now open to the owner.
- **Turning alerts off on one device turned them off on all.** The account's flag
  now goes with the last device.
- **Settings showed values the account did not have** after a failed save.
  `saveSetting` puts the old value back and says so.
- **An import called a dropped connection "could not be matched"** and cut a file
  at 2,000 rows. It now counts the two apart and offers the rest.
- **A list page said "unpublished, or the link is wrong"** for any failure, and a
  database error served a line of JSON. Only a 404 means gone.
- **"Try again" removed itself.** TanStack drops the error of a query with no
  data as soon as it asks again, so `isError` pages fell back to a skeleton and
  the keyboard's focus went to the top. `useShownError` keeps the failure up.
- **Every button that went `disabled` while saving lost the focus.** They are
  `aria-disabled` with a guard now, `SettingSwitch` included.

## Mistakes

- **Every sync test had one device.** Each half was right on its own; the pair
  lost rows. Ten minutes with two fake browsers against the real SQL found what
  the existing tests had passed over for months.
- **The first two-device test failed for the wrong reason:** its clock gave every
  request the same millisecond, which a real server never does. The harness was
  wrong, not the engine.
- **I wrote the Delete confirmation around `blur`** and checked it in a page that
  had no focus, where blur never fires. Safari gives a tapped button no focus
  either, so on an iPhone the armed button would have stayed armed.
- **The probe's push stub never ran.** The line before it had no semicolon, so
  the wrapped function became a call on the previous expression. "Alerts are off"
  passed anyway, because it is also what a browser without push says. A check
  that passes for the wrong reason hid it until the "on" case failed.
- **The probe took 128 seconds at 100% CPU.** Six windows were each drawing the
  moving background in software. Asking for reduced motion costs no coverage.
- **Reopening the same URL with a hash does not reload the page**, so a scenario
  tested the state of the one before it.

- **My two-press Delete was undone by a double-click.** The second click landed
  on "Delete for good" in the same spot, and a held Enter did the same. The
  independent review found it, not my probe, which waited between presses.
- **A mock that answers instantly hides what a page does while it waits.** The
  import's focus check passed on the old code until the answer took 500 ms.

- **I ran the live probe on `reely.space`, which redirects to `www`.** The mocks
  answer one exact origin, so it drove the signed-out page and clicked through
  to Google's sign-in form. The probe follows the redirect first now.
- **Two checks shared one notice.** The country check found the quiet-hours
  check's "not saved" still on screen and read the value too early: green
  locally, red two runs in three on the live site.

## What worked

- Putting the old behaviours back together, running the new tests once and
  restoring the files: 19 red in two runs of a few seconds.
- A probe that records what the page sent. "The account was not turned off" is
  invisible on screen and one line in the request log.

## Rules

1. A sync change is tested with two devices and the real SQL, never one.
2. Pull by the server's clock, never by the time of the edit.
3. What a person could publish, they can always take down. Paywalls guard making,
   not removing.
4. "No answer" and "no match" are different results. So are 404 and 500.
5. A control shows what the account has. If a save fails, it goes back.
6. Compare titles with `titleKey`, never by `id`.
7. A second press counts only after 500 ms, and never from a held key.
8. A page that failed reads `useShownError`, not `isError`. A control that is
   busy is `aria-disabled`, not `disabled`.
9. A check for "off" also needs a check for "on", or a stub that never ran passes.
