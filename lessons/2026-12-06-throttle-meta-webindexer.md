# meta-webindexer limited, not blocked: a random 25% reaches the Worker

## What

- Owner, after the 50% quota question: "Don't fully block but limit it so it don't suck our quota."
- meta-webindexer in the 24h to 2026-12-05 22:00 UTC: 13,433 Worker-answered requests over 10,588 distinct paths.
  7,210 `/movies/<id>`, 4,200 `/tv-shows/<id>`, ~1,400 Next client-segment payloads
  (`/…/__next.*.__PAGE__.txt`), 2,845 repeats of a path already fetched that day. It ignores robots.txt's
  Crawl-delay 10 (that would be ≤ 8,640/day) and sent 0 referred sessions in 30 days.
- `config/crawler-throttle.json` + `scripts/lib/crawler-throttle.mjs`: a fifth clause in `BLOCK_RULE_FIRST`. For
  the listed UAs, `/__next.` payloads are refused outright and other paths pass when
  `hash_in_range(1, 100, cf.random_seed) <= 25`. `/robots.txt` and `/sitemap*` are never throttled.
  `isCrawlerFire` treats the refusal as by design. Expected: ~13.4k → ~3k Worker invocations a day from Meta,
  with every page still reachable on a later try.

## Mistakes

- First idea was `to_string(http.request.timestamp.sec)` ending in a digit. `to_string()` only works in Transform
  Rule rewrites, and the filter-validate API refuses this token, so it would have failed at the PUT in CI.
  `hash_in_range(…, cf.random_seed)` is the documented all-plans sampler.
- Considered `cf.ray_id` suffixes as a random source: its tail repeats per edge machine (`…e218` twice in AMS
  20 minutes apart), so it samples machines, not requests.
- Can't tell a tail id from a prerendered page in the WAF, so prerendered pages (zero cost) are throttled too.
  Accepted: they pass on a later try.

## What worked

- Path shapes per UA (`clientRequestPath` with ids collapsed) found the payload fetches, a share that can be
  refused with no citation loss.
- One JSON, two readers (WAF + health classifier), and a test that the WAF expression names the same list.

## Rules

- To limit a wanted crawler on the free plan: a `hash_in_range(…, cf.random_seed)` clause in the existing block
  rule, never a sixth custom rule (the PUT is rejected whole) and never the single rate-limit rule (per IP).
- Every throttled 403 must be mirrored in `scripts/lib/crawler-403.mjs`, or `cf:health` goes red on a choice.
