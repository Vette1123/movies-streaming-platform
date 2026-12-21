# A price you can press, a check nobody asked for, and the wrong 787 people

## What

A sweep of production found nothing broken (0 kills, 0 5xx, 99/99 `seo:verify`,
0 open issues), so the work went where people or crawlers were being lost.

- **Pro.** In 45 days 31 people followed a support link and 2 started a
  purchase. The prices on `/support` were plain text and the only way to pay was
  a mail. Each plan is now a link to its own GitHub Sponsors checkout, with an
  "I have paid" mail that names the sign-in address. The other "Get Pro by
  email" buttons (footer, search, app menu) lead to `/support`.
- **Security check.** Page 2 of `/movies` loads by itself, and its check opened
  a dialog over people who were only scrolling: 17 pressed "Not now", 10 passed.
  A load nobody asked for now solves out of sight or not at all, and the list's
  "Try again" may ask on screen after 1.5s. Changing a filter also undoes an
  earlier "Not now".
- **Person pages.** `services/people.ts` read `cast` only, so Hans Zimmer's page
  listed chat shows and none of the films he scored. 346 of 787 people are not
  actors. `lib/person-credits.ts` leads with the job they are known for.
- **Who gets a person page.** `people:refresh` ranked by number of titles, which
  favours stunt crews and voice regulars. Daniel Radcliffe, Ian McKellen,
  Christian Bale and David Fincher had no page. The first six billed and the
  director now carry the title's votes: 787 to 1,558 people.
- **Tail pages.** Tail collections carry their films as links, an `ItemList` and
  breadcrumbs. Tail movie titles no longer promise a trailer their HTML lacks.

## Mistakes

- `pnpm typecheck | tail` was read as a pass. The exit code was `tail`'s, and
  the footer was using a component it never imported. The page returning 500 is
  what showed it.
- Proving the tests red, one loop copied three files to the SAME backup name, so
  two were lost. They came back from the git index and the edit scripts.
- The 31 to 2 drop was visible in the funnel for weeks while the price rows were
  collecting dead clicks.

- The new pricing shipped before an outside review. The review found the copy
  said the button "sends" an address when it only opens a draft, no way through
  for a desktop with no mail app, the GitHub requirement below the prices, and
  the install bar sitting on the Lifetime price at 390px. My own mobile check
  used an iframe, where the install bar never appears.

## What worked

- Splitting `security_check` by route: `/` was search, which people ask for;
  `/movies` was the page that loads itself. One number for both hid it.
- Reading the asset count from the deploy log (`--files`), so the person set can
  grow without a local build.

## Rules

- A price on a page is a button. If it cannot be pressed, it is a leak.
- A dialog needs a visitor who asked for something.
- Never read a pass from a piped command: write to a file and print `$?`.
- One backup path per file.
- Review money screens from real screenshots of a fresh visit, before merging.
- The "I have paid" subject must never contain the product's name plus "Pro": a
  Gmail filter answers that phrase with payment instructions.
