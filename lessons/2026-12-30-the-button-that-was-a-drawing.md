# The button that was a drawing

## What

The usage report said search use fell from 20% to 12% of active people. Nothing had
broken, but looking for the break found one that was already there.

- **The header's search box was a grey placeholder until the palette's code arrived.**
  On a cold phone visit (fast 4G, 4x CPU, live site) that was 0.9 to 1.9 s after the
  rest of the page answered. A tap on it did nothing.
- **The button now lives in the header itself** (`components/layouts/header-search.tsx`)
  and is in the static HTML. Only the palette loads later.
- **One inline listener keeps the tap for the whole wait** (`lib/early-search.ts`),
  before React and after it. It lights the button at once, and the palette opens when it
  lands. A click elsewhere, Escape, Back or leaving the page takes the request back.
- The label is whole or absent on a small phone: under 340 px it is the icon alone,
  centred. It read "Sear..." at 320 px.
- **A device in light mode no longer gets a white address bar** (and white scrollbars
  and form fields) over a site that is only ever dark. The page offered the browser both
  schemes, left from a light theme nobody can switch on.
- Keyboard focus on the button survives the load, because nothing is swapped.

## Why search use "fell"

Share of visitors who clicked something and also opened search:

| Came from           | 8 to 17 Dec | 18 to 25 Dec | 26 to 29 Dec |
| ------------------- | ----------- | ------------ | ------------ |
| not a search engine | 27%         | 46%          | 24%          |
| a search engine     | 10 of 23    | 10 of 23     | 5 of 78      |

The week it was compared with was the odd one, and the new Bing visitors land on the
title they wanted.

## Mistakes

- **I first called the live list broken.** `tap:probe` failed with "the list stopped at
  30 of 200 cards". The list was fine: the probe gives it 40 s and that visit was slow.
  Reading the network answers settled it in one run.
- **My first check found no search button on 3 of 6 pages and looked like an outage.** It
  read the page after a fixed 2.5 s. Timing when the button appears showed the real
  problem, which was smaller and fixable.
- PostHog showed 0 dead clicks on the placeholder in 60 days. That proves nothing: it
  loads after the page, so it cannot see the taps that were lost.
- **My first version opened search over the next page.** It had two mechanisms, one for
  before React and one for after, and "the last click decides" held only in the first.
  A tap on search and then on a film opened search over the film. My browser test had
  only tried the first case. The reviewer found it.
- **It also gave no sign that the tap had counted** before React arrived, which is most of
  the wait. The second reviewer found that. One mechanism for the whole wait fixed both
  and needed less code.

- The light-mode fault turned up because a reviewer asked about icons in a light theme.
  That theme cannot be reached, and looking at why showed what the browser was told.

## What worked

- Holding every script back in the browser, tapping, then letting them go. It tests each
  moment of a load on purpose, where a slow network only hits one by luck.
- Comparing the button's box before and after the load at ten widths, 195 to 1920 px.

## Rules

- A control that loads its panel later keeps the control in the first HTML. Load the
  panel, never the button.
- A drop in a share is checked against three periods and split by where people came
  from, before anybody looks for a bug.
- Analytics that loads late cannot prove that nothing went wrong early.
