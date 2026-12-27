# Things that arrive late, and a title no one could scroll to

## What

- **The title page's hero lost its title on a sideways phone.** The box was locked
  to `100svh` and its copy hung from the bottom, so what did not fit left through
  the top, where nothing scrolls: title at y -56 on 667x375, under the header on a
  320px phone, y -708 at 200% text. It may now grow until play (`lib/hero-box.ts`).
  At the sizes that already worked, title and player sit on the same pixels.
- **The resume line held its place.** The episode name lands after the season
  fetch and pushed the title 28px up, 3.9s in. Its line is reserved while a name is
  coming, and only then.
- **The rail placeholder was 24px too tall**, six times on the phone homepage, so
  a reader at the foot of the page was moved 144px when the rails resolved.
- **Share cards come from our own host** (`/api/og/card.jpg`), closing the limit
  in [2026-12-27-pictures-google-may-not-fetch.md](2026-12-27-pictures-google-may-not-fetch.md).
- `/tv` says linking is a supporter feature in the step that links, and the
  floating install bar stays off that page.

## Mistakes

- **The first run of the reach check called every page broken.** It took any
  `<header>` for the site header, and one further down the page won. A check that
  fails everywhere is measuring itself.
- **Dev numbers read as live ones again.** The homepage title grew 68px in dev,
  where the logo is fetched late; on live it ships in the HTML and nothing moves.
- `/tv` as a route prefix also matches `/tv-shows`: caught by the test, and it
  would have silenced the install bar on every series page.

- **The first version of the hero fix cut the Watch button** at the fold on a small
  sideways phone; the review caught it. Check what moved down, not only what came back.
- **The share card shipped behind our own firewall.** The rule that drops dead
  `.jpg` paths answered `/api/og/card.jpg` 403 for everyone, for under 10 minutes.
  The unit tests call the Worker directly and cannot see it; only the live check did.
- **A 200 and a byte count passed a wrong picture.** The homepage cache rule matched
  the path `/` on any host and ignored the query, and zone rules also run on what a
  Worker fetches. Every `wsrv.nl/?url=…` shared one cache entry, so posters in share
  cards had been wrong since 2026-10-30, and serving the finished card the same way
  made every card the same picture. Found by opening the file.
- **Large text was faked by restyling `<html>`.** That moves `rem` but not `rem` media
  queries, so the header looked broken at 200% when its rules for that case never
  ran. With the browser's own setting (CDP `Page.setFontSizes`) nothing overlaps at
  21 width and size pairs, and the hero fix still holds.
- A branch cut from `origin/main` without a fetch was cut from before the merge, and
  its red test was red for the wrong reason.

## What worked

- Worst-case text at 200% found the hero bug. Every normal screenshot was fine.
- `scripts/cls-sweep.mjs` now has a returning viewer and an Android-width home:
  both of these shifts were invisible to a first-time visitor.

## Rules

- **A bottom-anchored column needs a box that can grow.** Fixed height plus
  `justify-end` hides the overflow at the top, the one place no scroll reaches.
- **Turn the phone sideways** when checking anything sized in `svh`.
- **A placeholder copies the real element's box**, not one that looks about right.
- **A late line gets its space only while it is really coming**, or it is a blank.
- **Zone rules (cache, firewall) run on the Worker's own fetches and on every new
  path.** Name the host in a cache rule, and try a new address on live as a stranger.
- **For a picture, open the file.** Status, type and size all passed a wrong one.
- **Test large text with `Page.setFontSizes`,** never with a style on `<html>`.
