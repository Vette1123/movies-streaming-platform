# Reely on the TV

## What

An Android TV app: the site in TV mode (`?tv=1`, or the app's user agent) in a
WebView, driven by the remote. `pnpm tv:probe` drives the real pages and the real
player with remote keys. See `docs/tv.md`.

## Mistakes

- **Back claimed a press it did nothing with.** `history.back()` on the first page
  goes nowhere, and the page still told the app "handled", so the app could not be
  closed. Report what happened, not what was attempted.
- **Focus fell to `<body>` when a rail came alive.** `LazyRail` swaps its static
  cards for live ones, and the focused card went with them. A mouse user never
  notices; a remote user is stranded.
- **"OK plays" passed because OK did nothing.** The video was already playing. The
  check only meant something once "OK pauses" ran before it, and that was red: the
  house player had no Enter key at all.
- **The focus ring was missing from the first screenshot and every check was
  green.** They read `activeElement`, never the ring. Half of it was the probe (a
  headless page is not the focused window, so `:focus` does not apply without
  `Emulation.setFocusEmulationEnabled`), half was real: an accent ring around an
  accent button.
- **`iframe:focus` never matched.** Once focus is inside the frame the element
  stops matching, though it is still `document.activeElement`.
- **The bar that faded took the stalled-server notice with it.** The notice mounts
  inside the bar nine seconds in; the bar was gone after five. Before hiding a
  container, list everything that can appear in it later. The UI review found this
  by reading the code, not from a picture.
- **A focused row lost its title under the fixed header.** Clearing the header was
  not enough: scrolling "just far enough" stops at the poster, not at the title
  above it.
- **Only 960x540 was tested, because that is what a TV usually reports.** At
  1280x720, which some boxes report, the menu ran 17px under the search box and an
  arrow covered the hero's text. Both were live on laptops too, at 1280 to 1440px.
  Test the width where a layout switches, not only the usual one.
- **The probe reported itself as a visitor.** Walking the live site to confirm the
  release, its mocked account got 404s it was never meant to see, and the site filed
  them as two errors and two GitHub issues. Two of the ten browser scripts blocked
  analytics; now the helper they share does.
- **The APK script made a new signing key without a word** in any checkout without
  the old one. An update signed with it is refused by every TV.

## What worked

Looking at the pictures. The header painted over the player and the square ring
around rounded posters were visible in one glance and invisible to 35 checks.

A quarter of the home shot was black, on the live site too. It was the hero's
YouTube trailer drawn at half size: emulated 2x density does not reach a
cross-site frame. Real 2x (`--force-device-scale-factor=2`) showed it filling the
hero. Rule out the capture before fixing the page.

## Rules

- A check that something happens needs the opposite state first.
- Take a screenshot at every stop of a UI probe, and look at it before calling the
  probe green.
- A handler that can decline must say so honestly; the caller has a fallback.
- Anything that can never be regenerated (a signing key) gets a recoverable second
  copy before the first release.
