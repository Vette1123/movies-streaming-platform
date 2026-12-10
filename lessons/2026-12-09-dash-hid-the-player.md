# The DASH fix hid the player: the health gate did not know `isDash`

## What

- After the relay started translating vidlink's HEVC DASH (relay a50327b), its `/selftest` answered
  `master: { isDash: true }` with a 206 init segment. The site's health gate (`lib/pro/relay-health.ts`)
  and the canary both judge through `selftestPassed`, which knew only `isM3U`/`isFile`. Every
  answer read as "master is neither a playlist nor a file", so the relay was "down" and Reely Pro
  was hidden from every visitor even though the stream played.
- Fixed on both sides: `selftestPassed`/`selftestReason` accept `isDash` (site), and the relay's
  DASH selftest also reports `isM3U: true`, because the master it serves IS an HLS playlist.
  Either one alone reopens the gate. Both together keep an old site or an old relay safe.

## Mistakes

- The DASH change was tested end to end through the player, but not through the gate that decides
  whether the player is offered at all. A new walk shape is a contract change for every reader
  of `/selftest`, and there are three of them: the canary, the site's gate and the fallback canary.
- A local `pnpm relay:canary` run passed only because the uncommitted helper was on disk.
  Production was still judging with main's helper. A green local probe on a dirty tree proves
  nothing about the deployed code.

## What worked

- Running `curl /selftest` and reading the raw `master` object showed the missing field at once.

## Rules

- A new `/selftest` walk shape ships with a `selftestPassed` case in `tests/relay-canary.test.ts`
  in the same change.
- Report what the client consumes (`isM3U`), not only how the relay got there (`isDash`).
