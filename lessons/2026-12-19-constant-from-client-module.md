# Every /people portrait was requested with a function's source as its quality

**Date:** 2026-12-19 · **Area:** images, RSC boundary, referrals, motion

## What was wrong

`app/people/page.tsx` is a server component and imported `POSTER_QUALITY` from
`components/blurred-image.tsx`, which starts with `'use client'`. Across that
boundary Next hands the server a throwing function, not the number. It was
interpolated into the wsrv URL, so all 787 portraits on the live page asked for
`q=function(){throw Error("Attempted to call POSTER_QUALITY()…`. wsrv ignored
the bad value and still answered with a picture, so nothing looked broken.

## Fix

`POSTER_QUALITY` lives in `lib/image-loader.ts`, which has no directive, and all
ten importers read it from there. `tests/server-client-constants.test.ts` fails
on any server file that imports a constant from a client module.

Shipped in the same change (written 17-18 December, reviewed and tested now):

- A referral counts once the new account plays or saves something, not at
  sign-up. The gifts panel says how many are waiting.
- `/api/device/start` allows 10 live codes per IP and joins the WAF rate limit.
- The next-up row is remembered per account, so a second person on a shared
  browser never sees the first one's queue.
- Poster cards, history cards and the details hero animate in CSS. framer-motion
  leaves those bundles, and the hover lift works before hydration.
- `/people` tiles carry a 160w/320w srcset; a 1x screen takes the small one.
- A deploy warms wsrv for the homepage's preloaded images.

## Mistakes

- **TypeScript, lint and 1,702 tests all passed with the bug live.** The type
  across the boundary still says `number`. Only the dev server log showed it,
  in an image warning. Read the dev log after driving a page, not only the page.
- **The exit timer only ever set `copyGone` to true.** Framer's
  `AnimatePresence` reset itself; the CSS replacement did not, so a second play
  without a remount would have skipped the exit. A hand-written replacement for
  a library has to cover the way back as well.
- **`fill` inside a bare `<picture>`** logs a warning for every tile, because
  the element is static. Give the wrapper `absolute inset-0`.
- **The batch sat uncommitted in the main checkout for two days** while main
  moved on, and needed a 3-way apply to land.
