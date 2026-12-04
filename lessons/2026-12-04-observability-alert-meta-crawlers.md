# Observability at 90% of the daily limit: sample the logs, refuse the crawlers that cost it

## What

- **The alert.** Cloudflare mailed "Observability usage at 90% of the daily limit" on
  3 Dec for the Boogado66 account, which runs only Reely's Workers. Workers Logs writes
  one event per invocation of `movies-streaming-platform`. Invocations by day: 1 Dec
  33,305; 2 Dec 61,885; 3 Dec 118,369 (118,694 events).
- **3 Dec was Googlebot** (~77k invocations, real Google IPs). That was already fixed the
  same day by the inline payload (`2026-12-03-googlebot-paid-twice.md`). Googlebot was
  1,347 by 08:48 UTC on 4 Dec.
- **What was left on 4 Dec** (16,353 invocations by 08:48 UTC): meta-externalagent 7,230,
  ClaudeBot ~3,250, bingbot 2,590, Barkrowler 986, ExaSearchBot 189. meta-webindexer
  rendered pages and ran the client's own `/api/stream/health` (~2,500) and
  `/api/season-details` (~1,600) calls, although robots.txt disallows `/api/`.
- **Fixes:**
  - `observability.head_sampling_rate: 0.5` in `wrangler.jsonc`. The free plan caps the
    Worker at 100,000 requests a day, so the most it can now log is 50,000 events, a
    quarter of the allowance. `tests/observability-sampling.test.ts` pins it.
  - ClaudeBot, meta-externalagent and ExaSearchBot were added to `aiTraining`, and
    Barkrowler to `seoTools`, in `config/blocked-crawlers.json`. That list drives both
    robots.txt and the WAF block. `knowledge` in `config/ai-crawlers.json` is now
    GPTBot only. meta-webindexer and Claude-SearchBot stay allowed, so Meta AI and Claude
    can still cite the site.
  - WAF `BLOCK_RULE_FIRST` has a third clause: a verified bot on `/api/` outside
    `config/crawler-api-allow.json` (the same file `app/robots.ts` allows) and outside the
    machine prefixes gets a 403. `scripts/lib/crawler-403.mjs` mirrors it so `cf:health`
    doesn't grade it as an outage.
  - The footer's RSS link is a plain `<a>` (`lib/app-route.ts`). Through next/link it
    prefetched `/rss.xml/__next._tree.txt`, a 404 the Worker answered on every footer
    render.

## Mistakes

- **The alert read as a new attack. It was yesterday's Googlebot spike, already fixed.**
  Checking invocations per day first showed the cliff on 3 Dec and the recovery on 4 Dec,
  before any blocking was decided.
- **The `Chrome/131.0` fleet looked like a botnet. It is our own Deploy CI**
  (`scripts/lib/site-headers.mjs`, with the bypass header), and its bursts line up with
  Deploy run times. It costs no Worker invocations. Blocking it would have stalled
  deploys, as happened on 2026-11-19.
- **`/movies/null` looked like a component bug.** Every image builder already turns a null
  path into a data URI (`tests/image-url.test.ts`). Meta's crawlers lift the bare `null`
  token out of the inline RSC payload (`["$","$L8b",null,{"src":…}]`) and request it.
  There's no component to fix, and blocking meta-externalagent removes most of it.
- **`BLOCK_RULE_FIRST` was defined above `NOT_MACHINE_PATH`.** Referencing that constant
  from the rule would have thrown a TDZ error at load, so the rule moved below it.
- This reverses part of the 2026-11-12 "AI knowledge crawlers wanted" decision. It is one
  line to undo in each JSON file if either crawler ever sends visitors.

- **The alarm we had never fired.** `quota-watch.yml` is "hourly" (cron `37 * * * *`),
  but GitHub ran it about once a day (1 Dec 16:34, 2 Dec 14:05, 3 Dec 16:49), and the
  one run on 3 Dec fell outside the spike. No `quota` issue was ever opened. A GitHub
  schedule is a hint, not a clock. The alarm now runs from the Worker's own 5-minute
  cron (`lib/usage-watch.ts`, the :00 and :30 ticks): invocations and Workers Logs events
  account-wide, projected from 3 hours, mailed through `ALERT_EMAIL` at 50% of either
  free limit, repeated every 6 hours while high, and once on recovery. `cf:health
  --quota` also grades log events now, as the GitHub backstop.
- The `.env.local` token cannot mint a narrower one (`/tokens/permission_groups` 403),
  so `CF_USAGE_TOKEN` started as that broad token. Once the owner signed in as
  Boogado66, the dashboard session created `reely-usage-watch` (Account Analytics Read
  - Workers Observability Read, which is enough for the telemetry query) and PUT it
    into the secret from the page, so the value never left the browser. The 10:00 UTC tick
    read both counts with it (`wrangler tail`, which head sampling does not thin).

## What worked

- Workers Logs `calculations` grouped by `$workers.event.request.headers.user-agent`,
  with a path filter, named the caller of each junk path in one query.
- Red/green by copying the HEAD version of one file over the working copy, never a stash.

## Rules

- A Workers Logs alert is an invocation count. Read invocations per day before blaming
  today's traffic.
- Log sampling is the guarantee; blocking crawlers is the saving. Ship both.
- A budget alarm runs on a Cloudflare cron, never only on a GitHub schedule. Check an
  alarm's run history before trusting that it watches.
- A crawler that ignores the `/api/` Disallow gets a WAF 403, and `crawler-403.mjs` learns
  the path in the same change.
