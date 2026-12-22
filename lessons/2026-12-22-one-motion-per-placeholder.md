# One motion per placeholder

## What

The follow-up to [the tap that restyled the page](2026-12-22-the-tap-that-restyled-the-page.md): every control on 22 pages pressed, phone and desktop, looking for the same class of cost.

- **Search placeholders took 490 to 595ms of every second** on a desktop with no throttling, while somebody was typing. Each block pulsed and shimmered; together Chrome runs both on the main thread, either alone is 2 to 5ms. `Skeleton` keeps the sheen only.
- **The Watch button's breathing halo kept the main thread a quarter busy for nine seconds** on every arrival. It is now a still shadow.
- **Opening the filters on a phone built every section and re-rendered the poster grid inside the tap.** The page held the open flag. The overlay holds it now and its body mounts after the first paint (`usePaintedOpen`). Local, CPU 6x slower: about 2,000 to 400ms.
- **Picking a mood** built its grid in the tap. `useDeferredValue` lets the card light up first: 248 to 120ms, same setup.
- **The first poster is the largest paint on /movies** and was lazy with no priority. The first two are now eager and high priority.
- The menu and the search panel went blank while sliding shut, because `usePaintedOpen` emptied the body on close. It now stays until the next open.
- The install card sat on top of open panels and hid their last rows; it now steps aside until they close.
- `transition-all` is gone from the app, and lists of placeholders pulse as one element.
- `pnpm restyle:sweep` finds this class of problem; `pnpm tap:probe` times the taps.

## Mistakes

- **The still halo hid the keyboard focus ring on Watch Now.** It was a class in `globals.css`, outside the layers, so its `box-shadow` beat the ring utility, which is a box-shadow too. The independent review caught it; no test or screenshot at rest could.
- Hours went into why Chrome keeps the halo on the main thread, bisecting its CSS. Nothing explained it. Removing the animation took a minute.
- The first version of the sweep counted newly inserted elements as wasted restyling, by comparing page size before and after. A grid swapped for another grows by nothing, so it flagged three healthy taps.
- My red-check script also wrote the test file, so running it again put back a version I had already corrected.
- The mood grid looks broken on the dev server: `/api/filter` lives in the Worker. Stub it, or check on production.

## What worked

- A sweep that presses everything, instead of guessing which control is heavy.
- Reading INP `processing` apart from `delay`: it said the filters tap was our render, not the page's restyle.

## Rules

- One animation per element, and one animated element per group of placeholders.
- State that only an overlay reads lives in the overlay, never in the page behind it.
- A shadow on a focusable control is a Tailwind utility, never a class in `globals.css`.
- Results that follow a pick are deferred; the pick itself answers in the tap.
