# A test clip in tier zero shadows the real film

## What

- `movie:550` (Fight Club) sat in the production library plane, `reely-library`,
  as a 30-second "Fight Club (test clip)". Tier 0 answers before any provider,
  so every viewer of Fight Club got 30 seconds, and no check noticed: the
  canary and `trial:probe` both ask "does it stream", and it did.
- The relay fix of 2026-12-09 made the real film playable through vidlink, so
  the clip was not even the only working copy. Removed with
  `node scripts/ingest.mjs --cleanup --ty movie --id 550 --keep-history`; the
  catalog file name does not change, so the player binding stayed valid.
- Verified live: the catalog is `{ "titles": {} }`, the old manifest 404s,
  `trial:probe` answers `stream: true, why: relay_200` (tier 0 is out of the
  path), and the real film plays at `duration 8348.3 s` (02:19:08) instead of
  30.

## Mistakes

- The clip was treated as "the only live proof of tier 0" and left in a
  production plane. Proof that a tier works is not worth a fake title on a real
  id; a test belongs on a test id, or nowhere.
- Every stream check only asked whether bytes come back. A 30-second answer is
  a passing answer, so the shadowing was invisible to all of them.

## What worked

- Ingest's own `--cleanup` proves both directions: the catalog loses the key
  and the old manifest returns 404, then `trial:probe` shows the same title
  resolving through the relay.

## Rules

- Tier zero is for real hosted titles or nothing. Never ship a sample on a
  production title id.
- A playback check must look at duration (or bytes), not only "streams".
