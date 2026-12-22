# The notice people tapped

## What

- **The silent-frame notice now says "Not playing? Tap play in the video".** It said "This server is not playing" over a server that worked and was waiting for its own play button.
- **`StallNotice` is a caption, not a pill.** It had the same rounded shape as the two buttons under it, and 3 viewers tapped it.
- **On iOS the install card opens its two steps when tapped.** The November fix only changed how the tile looked, and people kept tapping it. The card also scrolls when large text makes it taller than the screen.
- `tests/dead-clicks.test.ts` pins all three.

## Checked and left alone

- **Server order.** Slot 2 stalled on 25 of 111 automatic rescues and 5 of 35 manual picks, slot 4 on 1 of 29 manual picks. Both loaded 6 of 6 titles in under 3 s from a home connection. A rescue starts on a connection that just failed, so its rate is not comparable with a manual pick.
- **Bing 4xx/5xx.** `GetCrawlIssues` returns 0 rows for both hosts. The 5xx count stays at 35-37 a day while our own logs show none, so it looks like a running total of old URLs.
- **Clicks on `.player-stage`.** They land on the empty bands above and below the video.

## Mistakes

- **I reported "the rescue server failed about half of its plays" from 15 plays.** The report mixed `silent` frames with stalls and automatic rescues with manual picks. Split by `via` it was 14% and 23%.
- **I first treated the notice as a styling problem.** Only the screenshot, with a play button in the middle of a "not playing" server, showed that the sentence itself was wrong.
- **The first version of the steps sat in the narrow text column.** At 320px and 200% text the card grew far past the top of the screen.

## Rules

- **Compare servers by `via`.** `stall_auto` and `switcher` arrivals are different populations.
- **If people keep tapping something after a restyle, make the tap do something.**
- **A message about a cross-origin frame states what the viewer can do, not whose fault it is.** The page cannot know.
