# Vault decoy rungs took the player away overnight

## What

- The relay canary went red at 22:58Z on 2026-12-07 (#292, #291): Fight Club and The Dark Knight
  failed on both relays, Inception played.
- Cause, reproduced on the Oracle VM with the relay's own `resolveVidlink`: vidlink's `mwVault`
  source now hands most titles **decoy rungs**. Every quality of Dark Knight is the same
  `www.fzmovies.net/movie-…--hmp4.htm` page (bad certificate); The Godfather's is
  `ailok.pe/info/The Godfather-480P-h265` (no DNS). 6 of 12 popular titles were `ailok.pe`, 2
  fzmovies, 1 `bcdnxw`, 1 had no stream; a carried title (Inception) still gets signed
  `bcdn…/*.mp4`.
- `pickQuality` took the first url it saw, so the relay advertised a file and died on
  `fetch failed`. Worse, the site's health gate (`relayUp`) walked The Dark Knight, so
  `/api/pro/ticket` refused EVERY title overnight: the 2026-11-25 outage again, with a new cause.
- Fixed in two places:
  - reely-resolver-relay #10: only an https url whose path is a media file counts. A decoy-only
    title answers 404 "no stream" and the player moves on. Deployed to the VM and relay-b.
  - Here: `providerLacks` + `degradedMiss` in `scripts/lib/relay-selftest.mjs`. A "no stream"
    answer is a per-title gap for the gate and the canary, the gate walks Inception, and the
    canary still pages when every title is a gap.

## Mistakes

- The canary's `fetch failed` named no host, and the first guess was the known `bcdnxw` refusal.
  The cause only showed once the walk ran on the VM and printed `err.cause`. A selftest that
  throws before recording `master.host` hides which host failed.
- The first relay-b deploy looked failed (the tail cut off on "attempt 1/4 failed, retrying").
  It retried in the background and probably landed, so the re-run likely spent a second 15
  credits. Capture the whole deploy log to a file the first time.
- The gate had been pinned to "the first non-degraded title" since 11-25. That is still one
  title, and any per-title failure class added later (decoys here) turns it back into a global
  outage.

## What worked

- SSH to the VM plus a probe script importing `/opt/reely-relay/vidlink.ts` with
  `--config /opt/reely-relay/deno.json`. Real upstream answers in one call, no guessing.
- A red test on the health gate (`{ up: false, reason: "no stream…" }`) proved the overnight
  outage before any fix.

## Rules

- The health gate's job is "is the relay alive", never "is this one title carried". Every
  per-title answer (refusal, gap, decoy) goes through `degradedMiss`, and only "every title
  failed" pages.
- A provider url is trusted only for its shape. Check that it is a media file before
  advertising it.
- Stop sampling a provider at the first `RateLimited`. Twelve titles in a burst tripped it.
