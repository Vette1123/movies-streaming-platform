---
paths:
  - 'tv/**'
  - 'components/tv/**'
  - 'lib/tv-mode.ts'
  - 'app/tv/page.tsx'
  - 'scripts/build-tv-apk.mjs'
  - 'scripts/tv-probe.mjs'
---

### Android TV app

The site in TV mode inside a WebView. Map, key table and signing: `docs/tv.md`.

- **`__reelyTvBack` / `__reelyTvMedia` return `true` only when they acted.** The Activity closes the app, or passes the key on, when they return `false`. Claiming a press you did nothing with traps the viewer.
- **Never leave focus on `<body>`.** A remote has no pointer to recover with. Anything that swaps or unmounts focused DOM (a `LazyRail`, a closing player) must hand focus on. `pnpm tv:probe` walks it.
- **Every `role="dialog"` must close on Escape.** Back sends it one and reports the press as used. A card that ignores it (the security check did) traps the viewer. Keys pressed inside an iframe never reach the page: listen in the frame too.
- **`iframe:focus` stops matching once focus is inside the frame.** Style from the other side (`:not(:focus-within)`).
- **Never work out play or pause from the player's `time` report.** Its `playing` is false while the film buffers. Send `toggle`.
- **The signing key can never change**, and `minSdkVersion` lives in both the manifest and `MIN_SDK` in the build script, which checks they agree.
- The Android side is not run by any check here. Keep it thin.
