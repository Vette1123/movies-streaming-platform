# 2027-01-02: The second dead server

## What

PostHog, people only, 60 days to 2027-01-02:

- **Dead servers.** The default server had 3,344 plays and 264 that never
  answered. The one automatic move rescued most of them, but 68 of 188 moved
  visits (36%) met a second dead server and stopped there, and 25 more left
  within 9 seconds of the move, in front of a blank picture with nothing on
  screen to explain it. 203 of 225 had no account, so no list to choose from.
  A film or an episode now moves twice (`MAX_STALL_HOPS`), and the line above
  the picture says so while the next server loads.
- **Episodes that are not out.** The card in the list started nothing and said
  nothing: 7 people tapped one 17 times in December. The hero's play button and
  the autoplay of the next episode never asked: 9 people started an episode
  before its air date. And an episode with no date after one still to air looked
  ready to play. All of them now go through `lib/airing.ts` and answer
  "Episode N is not out yet" with the date. The hero's button says so before
  the press ("S1 · E6 airs tomorrow").

`pnpm stall:probe` drives the first one in a real browser with `pnpm dev`
alone. `pnpm posthog:query --stalls` has two new columns, `third_server` and
`dead_end`: read them from about 2027-01-16. If `dead_end` stays near
`third_server`, the third server buys nothing and the limit goes back to one.

## Mistakes

- **The card was fixed on 2026-10-31 and the button next to it was not.** That
  fix stopped the list from starting an unaired episode. Nobody asked what else
  starts one, so the hero and the autoplay went on doing it for two months.
- **My first version of the hero check was wrong on the day an episode airs.**
  It read TMDB's `next_episode_to_air`, which names today's episode until the
  day is over, so the one behind it still played. The unit tests passed: I had
  written them from the same wrong idea. Driving a real show that airs daily
  found it in one press.
- **The number meant to judge the change was wrong.** `dead_end` counted the
  stalls of a whole session, while the limit is per film or episode: two titles
  rescued in one sitting read as a dead end. The stall event now carries how
  many moves its own stream had had (`hops`). Found by the code review.
- **The two scripts and the site disagreed on the last server.** The scripts
  went back to the start of the list, the site stops there. They agreed only
  because the default is the first one.
- **The hero asked the wrong season.** It loaded the season of the episode being
  resumed, so a shared link to tomorrow's episode, opened with no history, had no
  list to ask and played. Only a fourth browser case (link, no history) showed
  it. The list now follows what the button will start.
- **A true/false flag said "no response" about a server the viewer had just
  picked.** The line now belongs to the id of the server the move went to. The
  review found it, not the probe: no visit in it had pressed anything.
- **A reused scratch file name ran an old script.** The write was refused because
  the file existed, the next command ran what was there, and it put an old draft
  of a component back. Chain the run to the write, and give a script a new name.
- **The probe's first run failed on a line that was there.** The simulated
  server answered so fast that the message about the move lasted less than one
  look. The probe was wrong, not the page: a fake that answers in 0 ms is not a
  server.
- **The first wording wrapped at 320px,** and balancing the two lines left a
  lopsided box. Shorter words fixed what CSS could not.
- **A hydration error on the dev server cost a detour.** The season section is
  rendered by the browser alone in the static export, so visitors never meet it.
  Ask the live HTML (`<!--$!-->` marks a browser-only section) before chasing a
  dev-only mismatch.

## What worked

- Holding every play of 60 days against the air date on TMDB. It turned "the
  hero might do this too" into 9 people and the button they pressed
  (`is_resume` is only sent by the hero).
- Holding the servers' requests inside the browser. No second project, no fake
  servers and no edited `.env.local`.
- Reading the screenshots, not only the checks: the undated episodes and the
  wrapped line were both visible there and in no assertion.

## Rules

- When something must not start, list everything that can start it: the card,
  the hero, autoplay, a shared link. One function answers for all of them.
- A rescue the viewer cannot see is a second failure to them. Say what is being
  tried while it is tried, and never at a dead end.
- State about "the server" or "the episode" holds its id, never a boolean: the
  thing can change under it.
- Test a date rule on the day itself, not only the day before and after.
