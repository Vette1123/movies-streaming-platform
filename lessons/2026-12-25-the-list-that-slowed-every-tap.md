# The list that slowed every tap

## What

A full sweep. Every existing check was green before anything changed, so the
finds came from real visitors' slow taps and from reading the live sitemap.

- **A long poster grid slowed every tap on the page.** After scrolling to 200
  cards, opening the menu on a phone took 232 ms, because the browser painted
  every card again. `.card-grid > a` now has `content-visibility: auto`, a 2:3
  box and a 64px clip margin. Median tap on live, CPU 6x: phone menu 232 to 152
  ms, desktop search 184 to 120 ms. The grid's height does not change.
- **72 year pages told Google they had not changed since January 2024.** Their
  intro has named the year's top titles since 2026-12-19. Six of them were
  crawled and not indexed. They carry `YEAR_PAGES_CHANGED_AT`, typed by hand.
  `/support` and the policy pages, which had the same launch date, now carry none.
- **A card with no poster was smaller than its neighbours** between about 560 and
  640px wide: capped at 250px in a 278px column.
- **At 200% zoom on a phone the search button lay on the heart and the logo**, so
  neither could be tapped, and a card with no poster showed an icon and no title.
- `cf:health` names a sixth scanner wordlist. `tap:probe` measures a tap on a
  200-card list and on an episode.

## Mistakes

- **The first A/B loaded a new page for each side** and the noise was larger than
  the effect. Switching the rule on and off between taps on one loaded page gave
  a clear answer.
- **The season tap timed an empty season.** `/api/season-details` refuses a
  browser without the CI pass, and 88 ms looked like good news.
- **I read the year pages' last change as 12-23** from the file's newest commit.
  That commit only moved code to another file. The text changed on 12-19.
- **Raising the root font size from script is not 200% text.** Media queries keep
  using the browser's own size, so the install banner looked broken when its
  layout for that case is fine. Half the width at twice the pixel ratio is the
  honest test, and it showed the header fault that was real.
- **My own checks covered 390 and 1440px only.** The reviewer read the CSS and
  found the blank card between them.
- **Hiding the icon on tiny blank cards emptied a 56px thumbnail** in the "next up"
  panel, which prints the name beside it. I had changed a shared component without
  looking at its smallest user; the second review did.
- **Two of my scripts hung**: one had no deadline, one ran `cat` on an empty file
  list and waited for input.
- **Git Bash rewrote `/movies` to a Windows path**, so a sweep measured nothing.
  It said so and failed, which is the only reason I noticed.

- **`seo:verify` called ten good pages broken** after the deploy. Given the `www`
  address it wanted `www.www.reely.space`. A check that fails right after a
  release is not proof the release did it: run it the way it passed before.

## What worked

- Comparing the live sitemap's dates per family of pages. One wrong constant was
  visible in a minute.
- Feeding the grid titles with no poster, in Arabic, in Japanese and in one long
  German word, by answering `/api/filter` from the test browser.

## Rules

- A `lastmod` is the day the visible page changed. Not the launch, not the build,
  and not the last commit that touched the file.
- A list that grows needs `content-visibility` on its rows, with the row's height
  known before it is drawn.
- Compare two versions of a rule on one loaded page, not on two loads.
- Test 200% zoom as half the viewport width.
