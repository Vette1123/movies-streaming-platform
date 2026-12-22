# Measure the suspect directly

## What

- The menu looked slower after the last release (144 to 208-248ms). It was the PC: at 63-100% CPU one tap swings 2x, and three versions taking turns on one page overlapped completely.
- A sheet now moves focus one frame after the tap (`lib/overlay-focus.ts`). Focusing inside it made the browser style the new panel twice.
- Search and the Watch Together remote give focus back to their button on close. Radix only does that for its own trigger, and both open from plain state.
- The server switcher is timed at last: `pnpm tap:probe` answers the sign-in itself. 152ms on the production build, CPU 6x slower, so it needed no fix.
- The install card drops its tile and second line under 14rem (a 320px phone at 200% zoom), the footer no longer widens the page there, and the card hides at once behind an open panel (it lingered 0.5s).
- Every package updated, `video/` included, where Remotion 4.0.551 made both security overrides unnecessary.

## Mistakes

- **I nearly patched `document.addEventListener` to delay PostHog's click listener.** A CPU profile said 71ms a tap, and one A/B run agreed (112 vs 56ms). A second A/B run did not, and timing the listener itself gave 8.5ms. The profiler's own overhead was most of the number.
- My first version of the focus change picked the button after the frame, when the menu had filled in, so focus landed on "Install app" instead of Close. Running the same overlay pass on the live site showed the difference.
- My card check compared the buttons with the card, never the card with the screen, so it passed while the card hung off the bottom edge. The reviewer saw it in my own screenshot.
- Returning focus on every close put it on the search button after picking a film too, where Space reopens search.
- Ran the player probe on port 3018. The player only accepts the page on 3000, so the stream never started. A dev server that outlived its shell also cannot start processes on Windows: exit code 3221225794, and every title page is a 500.
- Ran `pnpm install` in `video/` while its `node_modules` was still a link into the main checkout. pnpm refused, so nothing was lost.

## What worked

- One script that opens every kind of overlay and prints where focus goes, run on the new build and on the live site.

## Rules

- `animate-in duration-500` also sets `transition-duration`, and the default property is `all`: a later `visibility` or `opacity` change on that element is delayed too. Add `transition: none` where it must be instant.
- `grid` without `grid-cols-1` lets one wide child widen the page.
- A profile names a suspect; it does not price it. Wrap the function and time it before writing a fix, above all before touching a browser global.
- One A/B run that agrees with you is not a result. Repeat it in the opposite order.
- A dialog opened by state needs `onCloseAutoFocus` calling `returnFocusTo`; `tests/overlay-focus.test.ts` fails without it.
