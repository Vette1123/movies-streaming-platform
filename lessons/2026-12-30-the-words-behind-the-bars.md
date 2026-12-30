# The words behind the bars

## What

Most titles on the site are not built ahead of time. The Worker makes the page when
somebody asks for it. On a phone, the biggest thing on such a page went from 1.3 s to
3.3 s (LCP p75): the visitor looked at grey bars until React had loaded, asked for the
data and drawn it. The Worker had held the words the whole time.

- **The loading screen now carries the real title, tagline, facts and synopsis.** Four
  marked elements in `app/media-fallback/page.tsx`, filled by the Worker from
  `lib/first-screen.ts`. In a local browser the words are up in 64 to 270 ms.
- **They do not move when React arrives.** The skeleton and the real hero take their
  classes from the same constants in `lib/hero-box.ts`.
- **They do not move while the page is still downloading either.** The copy hangs from the
  bottom of the screen, so a browser that painted between the title and the synopsis
  showed the title low and then pushed it up: a layout shift of 0.154 on a phone, over
  Google's 0.1 limit. The copy now waits for the element that closes it (`HERO_WHOLE`), on
  title pages of both kinds and on the homepage slide. It is 0 at every cut tried.
- **The page has one `<h1>`, and it is the one people read.** The crawler block steps
  down to an `<h2>`.
- **The logo is asked for early** when the page carries its data with it, which is what a
  visitor from a search engine gets.
- **A 58-letter title wraps.** It ran 876 px wide on a 360 px phone and was cut off, on
  every title page and before this change. Arabic titles read right to left.
- `cf:health` names one more family of scanner requests: guesses at app manifests and APIs.

## Mistakes

- **Importing one class string pulled React into the Worker.** `lib/first-screen.ts` took
  the chip style from `chip.tsx` and the bundle went from 561 to 596 KB. The style now
  lives in `components/ui/chip-variants.ts`, which imports no React.
- **Full width on the title broke the gradient on the homepage.** It was added so that an
  Arabic title and tagline sit on the same side. The homepage title is painted by a
  gradient that runs across its box, so a wider box changed its colours. Only a homepage
  screenshot showed it. Only the detail page takes the full width now.
- **"Layout shift 0.0000" was nearly shipped as proven, and it was luck.** Every load had
  arrived whole. One run in about twenty read 0.0234, and thirteen repeats read 0. What
  settled it was cutting the response at each slot on purpose: the cut before the
  synopsis gave 0.0234 exactly.
- **A screenshot called final was an error page.** The probe started before its server, and
  the picture of the longest title was "This site can't be reached". The reviewer who
  opened the file saw it; the numbers beside it had looked fine.
- **The placeholder row had five circles and the real one six.** On a 320 px phone the real
  row wraps, and the words jumped 79 px. The common phone sizes hid it. Drawing six moved
  the jump to titles with no trailer. The row now fits six on one line from 320 px up.
- **I measured the row with "Watch Now" only.** A returning viewer's button reads "Resume
  S10 · E12", which wrapped the row at 640 px and 768 px. The reviewer found it by adding up
  the classes. Measure a row with its longest label.
- **The title faded out on top of the logo.** One `transition-opacity` served both ways, so
  the title read twice for 300 ms, though the comment above it said it left at once.
- **Old numbers came from an old build.** Wrangler kept serving the previous bundle after a
  rebuild, and one round of measurements described code that was gone.

## What worked

- Handing React an empty string through `dangerouslySetInnerHTML` with
  `suppressHydrationWarning`. React leaves the inside alone, so the Worker's words stay and
  no #418 is thrown.
- Measuring the same element before and after React arrives, on real titles, instead of
  comparing two screenshots by eye.
- Worst-case titles sent through the real Worker: 200 letters, one letter with nothing
  else, Arabic with `<` and quotes, one long word, and text at 200%.

## Rules

- When the server already holds the words, the loading screen shows them. A bar is for
  something nobody knows yet.
- A loading screen and the thing it stands for share their classes. Two copies drift.
- Anything the Worker imports is checked for what it brings along. The build prints the
  bundle size; read it.
- Restart wrangler after every rebuild before believing a number.
- A page that hangs from the bottom is tested half-arrived: cut the response inside the
  hero and send the rest later. A whole page from a local server never shows it.
- An odd number that will not repeat has a cause. Find the condition, do not average it out.
- Re-check on 2027-01-13: phone LCP p75 on pages built on request, 3.3 s before this.
