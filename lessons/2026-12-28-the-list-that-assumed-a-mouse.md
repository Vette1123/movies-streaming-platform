# The list that assumed a mouse

## What

The reviews of [the episodes in the page](2026-12-28-the-episodes-google-never-saw.md)
also turned up faults that were there before it. All of them are in the Episodes
section of a series page:

- **Enter played a card of the season just left, saved under the season just
  picked.** The old list stays on screen while the next one loads, and it only had
  `pointer-events-none`, which stops a mouse. It is `inert` now.
- **Starting episode 10 ticked the nine before it and said nothing.** The ticks stay
  (it is how the page knows what was watched), and more than one now comes with an
  Undo.
- **"Show all" had no way back**, and pressing it with a keyboard left the focus
  hundreds of cards from where it was.
- The watched tick was 28px on a phone, and a miss started the episode. Its hit area
  is 44px.
- Titles were cut to one line on a computer. Every card without a picture of its own
  looked the same. 67 seasons made seven rows of tabs before the first episode.
- The focus ring was 2.99:1 on this background. It needs 3:1.
- Every toast was white on a site that is only dark. Sonner needs to be told.

## Mistakes

- **Giving series a `lastmod` of their own broke `pnpm seo:verify`.** It demanded one
  day for every dated page. The run against localhost passed before the merge,
  because the sitemap index names the live domain and the check followed it there,
  to the old files. It failed on the first run after the deploy. The check now
  expects one day per kind (`scripts/lib/sitemap-mix.mjs`) and stays on the site
  under test.
- **I capped the wall of season tabs and forgot its loading state,** which would have
  jumped 180px when the real one arrived. Both call `tabRow()` now.
- **"Show" on an episode that has not aired still lost the focus.** Its card has no
  other button, so my fix found the one about to go. The test only read that a focus
  call was there. A run with the clock set back to May 2011 showed it.
- **The first test for the focus ring counted two values.** The five accents set
  their own, further down the same file. Grep a token before counting it.
- **A hydration error in the dev server looked like a fault in the last deploy.**
  The dev server renders this section on the server, and the static export leaves
  it to the browser. The built HTML answers that question in one command.

## What worked

- Asking PostHog before fixing the next suspect. "A season somebody picks can be
  refused" was true, for one person in 14 days, so it stayed as it is.

## Rules

- A list that must not be used for a moment gets `inert`, never only
  `pointer-events-none`.
- When a change gives one kind of page its own rule, search `scripts/` for the check
  that assumes one rule for all.
- After a deploy that touches the sitemap, run `pnpm seo:verify` on production
  before calling the work finished.
