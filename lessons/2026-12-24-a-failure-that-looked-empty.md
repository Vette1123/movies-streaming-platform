# A failure that looked empty

## What

- **Four account sections hid a failed request.** On a server error, Lists said
  "No lists yet", Gifts showed zero codes, and the public page's settings stayed a
  skeleton for good. "Download everything" saved a file without the lists and
  said nothing, on the page whose last button deletes the account. A new gift
  code that could not be shown said nothing either, so the next step was to make
  another. None of it was reported: only a thrown `fetch` was tracked, never a 500.
- `lib/account-load.ts` is now the one way these sections read. It answers
  `null` for "no answer" and never an empty default, reports the status, and on
  a 401 settles the tab as signed out.
- `components/account/load-failed.tsx` is the one notice, with a retry. For you
  and Coming up already had the words, without a button.
- **Error text was about 2:1 on the dark page.** `--destructive` is a fill that
  carries white text, and every `text-destructive` used it as a text colour. The
  text has its own token now: 7.2:1 on the dark page.
- **A long name pushed the page sideways on a phone** in Lists, the list editor,
  the community page and every public profile. `grid sm:grid-cols-2` has no
  column rule below `sm`, so the one column is `auto` and grows to fit the
  longest `truncate`. `grid-cols-1` is `minmax(0, 1fr)`, which does not.
- `pnpm account:probe` drives all of it signed in by mocks, at three sizes, in
  about ten seconds.

## Mistakes

- The first retry swapped the notice for a skeleton. Keyboard focus fell to the
  top of the page and a second failure flashed. The notice now stays and its
  button says "Trying…". Then a retry that worked dropped the focus too, because
  the focused button goes with the notice; the heading takes it now.
- 81 of 81 browser checks passed with the warning unreadable. The checks asked
  whether the words were there; the picture showed nobody could read them.
- 117 of 117 passed with the data page shifted sideways. The check asked for
  `scrollWidth`, and the layout clips above `<main>`, so the answer is always 0.
  The probe measures each element against the right edge instead.
- The width was only measured while a section was failing, which is the short
  version of the page. The long names are in the version that works.
- 123 of 123 passed with the rating split nine stars and one: `flex-wrap` fits
  anything and arranges nothing. It is two rows of five on a phone now.
- I set the root font size from script to imitate large text and nearly "fixed"
  an install banner that was fine: `rem` media queries follow the browser's own
  setting, not the page's. Half the width at twice the scale is real 200% zoom.
- The probe crashed on its first live run: `/lists` is challenged for a headless
  Chrome, which is on record. A script states where it cannot go; this one skips
  that page outside localhost and prints it.

## What worked

- The signed-in mock in `tv-probe.mjs` (hint cookie, cached profile, a faked
  `/api/auth/refresh`) opens every account section with no account and no D1.
- Undoing one fix at a time and running the probe: five undone, five red.
- Tailwind 4 reads `--text-color-*` before `--color-*`, so one line gave every
  `text-destructive` a colour of its own and left the fills alone.

## Rules

- **A failed read is `null`, never `[]`.** The empty state is an answer, and
  only the server can give it.
- An export that is missing something says so next to the button.
- A fill colour is not a text colour. `tests/error-text-contrast.test.ts`
  measures both themes.
- **A grid that holds a name somebody typed starts with `grid-cols-1`.**
- Green checks are not a look at the picture. Look at the picture.
