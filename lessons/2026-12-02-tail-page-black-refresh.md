# Tail pages refreshed to a black screen

## What

Reloading a tail-id detail page (`/movies/400617`, 96% of Worker traffic) showed a near-black page for 2-4 s on a phone. The Worker serves the `app/media-fallback` shell, whose server HTML is the `bg-slate-900` skeleton. The hero `<img>` is client-mounted, so its download started only after hydration, and `BlurredImage` then held it at opacity-0 (`canVeil` is true for client mounts) until it loaded: a second dark gap. Measured on desktop: payload preload done at 198 ms, JS finished at 869 ms, image request after that. Prerendered pages were fine (hero `<img>` in the HTML).

Fix: `lib/hero-preload.ts` returns the hero's preload links as data (landscape srcset, portrait `<picture>` source, poster fallback). `preloadHeroImage` (react-dom) and the Worker's head block (`heroImageLinks`) both read it, so the Worker's `<link rel="preload" as="image" imagesrcset imagesizes media fetchpriority="high">` matches the hero's candidates and the image downloads with the HTML. At mount the `<img>` is `complete`, so the veil is skipped.

## Mistakes

- The 2026-11-09 fix preloaded the payload only and called the image a non-issue; the image is the other half of what a tail page waits on.
- First draft of the shared logic lived inside a client component (`hero-image.tsx`); the Worker cannot import that, so the data had to move to a pure module. The quality constant is duplicated there (65) and pinned to `HERO_QUALITY` by a test.

## What worked

- Reusing the prerendered path's own preload instead of writing a second srcset builder for the Worker.
- Red check by swapping the committed `worker.js` back in: 3 new tests failed, green with the fix.

## Rules

- Anything the client mounts after hydration and that is the first thing on screen gets a Worker-head preload built from the same module the component uses.
- A preload only helps if its `imagesrcset`/`imagesizes`/`media` equal the `<img>`'s; one module, one test.
- Left undone: the skeleton itself is still dark until hydration (an element in `<body>` from the Worker risks React #418, see 2026-11-09).
