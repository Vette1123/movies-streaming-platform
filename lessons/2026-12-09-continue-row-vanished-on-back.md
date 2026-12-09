# "Pick up where you left off" vanished on every return to the homepage

## What

- The owner saw the row "hidden sometimes". Five cold loads in the signed-in browser all showed it.
  Client navigation did not. After `/movies` or `/next-up` → Back, the row was absent at 200 ms
  and present at 800 ms. On a cold Worker that gap is 1–2 s.
- Cause: `useNextUp` started every mount from `items: []` and refetched. Next.js remounts the
  homepage on every return, so the row disappeared and then pushed the restored scroll position
  down when the answer arrived.
- Fix: the hook keeps the last answer for the tab (`rememberNextUp`, module memory). A remount
  paints it on the first render and refreshes in place. A 401/402 forgets it. It is not stored in
  localStorage, so hydration still matches the server HTML.

## Mistakes

- First suspects were the CSS scroll-reveal wrapper, cookies, a sync window that deletes rows,
  and failed requests. PostHog showed zero `next_up` errors, sync upserts, and the cookies were
  fine. A cold-load probe passed 5/5 and nearly closed the case as "can't reproduce". The bug was
  only on client navigation, the path a person actually takes.

## What worked

- Same-origin iframes driven from the page: click a nav link, `history.back()`, sample the row at
  200/800/2000/4000 ms. That gives timing, not a single snapshot.

## Rules

- A row that renders "nothing until it has something" must remember its last answer across
  remounts, or every Back is a cold start.
- Reproduce "sometimes" on client navigation and Back, not just on reloads.
