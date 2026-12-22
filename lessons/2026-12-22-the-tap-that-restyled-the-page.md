# The tap that restyled the page

## What

- **Pages load fast; taps on Android were slow.** Lighthouse is 98/99 and LCP p75 is under 2.5s almost everywhere, but INP p75 on Android Chrome was 396ms (target 200) against 56ms on iOS Safari. The slowest targets were search, the menu and the server switcher.
- **Opening any overlay recomputed the style of every element (~1,600) inside the tap.** Radix writes `pointer-events: none` on `<body>`, and react-remove-scroll writes `--removed-body-scroll-bar-size` there. Both are inherited. `styles/globals.css` now keeps `<body>` at `auto`, blocks the page with one fixed `body[data-scroll-locked]::before` layer, and registers the variable with `inherits: false`.
- Measured on the live homepage with the rules injected, CPU 6x slower, median of 3: menu 440 → 208ms, search 400 → 336ms.
- **The security check could freeze the search field.** It solves in a same-origin frame, so it computes on the page's own main thread, and a search asks for it 400ms after a keystroke. `lib/challenge-hop.ts` now waits for 700ms without typing (3s at most) before mounting it. The check itself and the WAF rule are unchanged.
- `pnpm tap:probe` measures the taps.

## Mistakes

- Removing one of the two inherited properties looked like it did nothing: the other still restyled the whole page. Both have to go.
- The probe's title-page taps cannot run against production: headless Chrome meets the bot check there. Use localhost for those, the live homepage for the rest.

- Two regressions of my own, caught by an independent review before merging: the install prompt and toasts float above the overlays, so with `<body>` at `auto` they became tappable over an open menu; and a retyped search waiting for quiet left a running check with nobody waiting, which threw it away.

## What worked

- Reading INP by OS before by page: the 7x gap between Android and iOS pointed at main-thread cost, not at one component.
- Injecting the candidate CSS into the live page (`--css`) before writing any code.

## Rules

- Never set an inherited property or variable on `<body>` or `<html>` in response to a tap. If a library does it, stop the inheritance in CSS.
- A Radix or react-remove-scroll upgrade can rename what these rules answer; `tests/overlay-restyle.test.ts` fails if it does.
- Judge this by Android INP in PostHog `$web_vitals`, from 2026-12-23 on. A slowed desktop CPU is not a phone.
