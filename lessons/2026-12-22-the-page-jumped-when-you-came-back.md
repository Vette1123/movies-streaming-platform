# The page jumped when you came back

## What

- Real visitors saw layout jumps above 0.25 on lists, title pages and the homepage. Load tests showed 0,
  because every jump needed a scroll first, then Back, a refresh, or the end of a list.
- `pnpm cls:sweep` drives ten pages through load, scroll, open, Back, refresh and full-page Back, and
  names the block that moved. Before and after, worst step: homepage Back 0.495 to 0, genre scroll 0.488
  to 0, homepage reaching the footer 0.466 to 0.023, mood Back 0.286 to 0, phone TV refresh 0.297 to 0.025.
- Four causes:
  1. Rails off screen claimed the wrong height (`.cv-auto` in `styles/globals.css`).
  2. The footer was one element shared by every page, so Back slid it across the screen. It is now new
     per page (`components/layouts/per-page.tsx`).
  3. Endless lists pushed the footer and sponsor card down with every page they loaded. Both now wait
     for the end of the list (`hooks/use-hold-footer.ts`).
  4. The placeholder for a season was always eight cards. A ten-episode season grew by 274px on a phone,
     and the restored scroll position moved with it. It now takes the season's own episode count and
     shares its boxes with the real card (`seasonPlaceholder` in `lib/season-tabs.ts`).
- From tablet width up, episode pictures had filled only 45% of their card since 2026-10-31. They fill it now. On a small
  phone with a very large font the picture sits above the text, so titles no longer break mid-word.
- `/advertise` and the README say where the sponsor card sits on a long list.
- `seo:verify` says when the sitemap files come from two different builds, and rereads them past the cache.
- PostHog now records which element moved in a layout jump.

## Mistakes

- Called this "2 people on /movies" in the previous report and changed nothing, on the strength of one
  load test that never scrolled. The field data also named title pages and the homepage.
- The rail heights came from the 2026-09-19 lesson, which measured the full box. `contain-intrinsic-size`
  sets the content box, so the padding was counted twice for three months.
- Wrote the list rule in CSS and called genre pages done. The genre grid never set the flag that the rule
  reads. Only the sweep showed it.
- Moving the sponsor card broke a sentence on `/advertise` that sells its position. The reviewer found it.
- The 45% cap was a fix for a 320px phone at double font size, with no breakpoint on it. Its own
  placeholder kept the full width, so the two disagreed in plain sight for seven weeks.
- Two browser probes shared a debugging port and each read the other's page.
- The sweep took a filter that matched no page, measured nothing and passed ("0 of 0"). It now fails.

## What worked

- Reading what the scroll position did, not only what moved: 2000, 2274, 2000 showed that the restore was
  right and the placeholder was wrong. Weakening the restore would have hidden it.
- Class names in one constant used by both the card and its placeholder, and a test that counts the uses.

## Rules

- Measure layout stability after a scroll, on Back and on refresh. A load alone proves nothing.
- A placeholder takes its size from the data already on the page, and shares its classes with the real thing.
- A size limit added for a small screen names the width where it ends.
- Before moving something that is sold or described elsewhere, search for the words that describe it.
