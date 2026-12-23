# The bot check and new-window links, with only a remote

## What

The first TV release listed what nobody had seen work. Walking that list found four
faults, all reproduced with `pnpm tv:probe` before the fix:

- **New-window links did nothing.** The app refuses second windows on purpose, because
  that is how embeds open adverts. It also refused ours, the supporter checkout among
  them. In TV mode they now open in the one window (`components/tv/tv-remote.tsx`).
- **Back could not close the security check.** Back sends Escape to the open dialog and
  reports the press as used. The check (`lib/challenge-hop.ts`) ignored Escape, so the
  viewer was stuck behind it for its whole minute. Closing it also left focus on
  `<body>`. Escape now closes it for keyboards too, and focus returns to the search box.
- **The check did not fit a short screen.** At 800x360, and on any phone held sideways,
  it ran 25px off both edges and cut into "Not now". Its focus ring was clipped as well.
- **A film that was buffering could not be paused**, by a remote, a click, Space or K. The
  player's fix is in `reely-pro-player`; here the play/pause key sends `toggle` and lets
  the player settle it. `pnpm pause:probe` checks the desktop side.

Two worries turned out to be nothing: a press takes 32 to 96 ms with the CPU slowed six
times, and the filter lets the app's own headers through.

## Mistakes

- "Cloudflare's check has not been seen" went into the last report as something only a
  TV could show. `curl` with the app's headers shows which addresses are checked, and a
  mocked check shows whether a remote can answer it. Both took minutes.
- Called the tick box unreachable after one press of Down. It takes two: the page, then
  the box. A trace of the key events settled it. Trace before calling it broken.
- Waited two minutes for the plans on `/support`: the probe's mock account is already a
  supporter, who is not shown them. Match the account to the person the page is for.
- The first Escape fix worked only with focus on "Not now". The card opens with focus in
  its frame, and the page never hears keys pressed there. The unit test called the page's
  listener directly, so it passed. A reviewer caught it; the probe now presses the real key.
- The play/pause check failed once with two probes running, and looked like load. It was
  the buffering fault. A check that fails once has a reason: find it before rerunning.
- Reported 14 leftover worktree folders as "dead links or nothing". Four held thousands of
  links. They were safe to remove, but that was not known until each was walked.
- Nearly went after a 400 ms first press in our code. The handler took 6 ms; the rest was
  the graphics driver filling an empty shader cache. Check for a slow press at full CPU
  speed first: if throttling barely changes it, it is not our JavaScript.

## Rules

- Chrome's `--enable-spatial-navigation` is what WebView does on a device with no
  touchscreen. Any probe that stands in for a TV needs it.
- Anything with `role="dialog"` closes on Escape, and gives focus back when it goes. If it
  holds an iframe, listen inside the frame as well.
- "Not tested" in a report is a list of things to try, not a disclaimer.
