# The gate in front of search visitors

## What

A full sweep. Every check was green (Worker, error board, CI, 110 live SEO
checks), so the find came from two counters that disagreed: Bing counted 38 to 75
clicks a week, and PostHog saw about 5 visitors a week from Bing, DuckDuckGo and
Yahoo together, down from about 137.

The drop starts on 2026-11-20, the day the Managed Challenge went on every title
and franchise page (#226). In 24 hours, 22 addresses arrived from a search result
and met the challenge. 6 of them never got through.

- **A visitor from a search result is let into the page.** The WAF rule skips the
  page gate when the referrer is in `config/search-referers.json`. The data APIs
  stay gated, and so is everybody else: 9,340 addresses were challenged on title
  pages that day and 195 passed.
- **Their page carries its own data.** They hold no pass, and `/api/media` is
  gated, so the Worker writes the payload into the page, as it already did for
  Googlebot. Franchise pages now do it too, for both. One Worker call, not two.
- **A TV page never covers itself with the check.** Its season list loads by
  itself, so it solves out of sight and offers "Try again", like a long list.
- **The season list stops retrying a refusal.** Its own `retry: 3` replaced the
  app-wide rule that a 4xx is an answer, and sent a refused check four times.
- **"Try again" keeps the keyboard and the TV remote in place.** The skeleton
  replaced the focused button, so focus fell to the top of the page. It now goes
  to the selected season tab, and stays there after "Not now".

## Mistakes

- **The WAF exemption alone was nearly the whole fix.** It passed its tests. The
  page would then have asked for its data without a pass, and the check would have
  opened on top of the page ten seconds later: the same wall, one step further in.
- **Yandex was in the first list**, while its crawler is refused by our own rules.
- **I read `security_check` as a funnel** ("72 shown, 66 dismissed"). Each event is
  how one check ENDED, so "shown" means it was not solved out of sight, and
  "dismissed" is a different check, not a share of those.
- **I called tap speed good from one total.** Split by page and date, phone taps
  on title pages went from 308 to 192 ms (p75) after the 25 Dec work, and home and
  hub pages are still above 400 ms on a sample of 5 or 6 people.
- **The first focus fix put it under the sticky header** at 200% zoom: the tab was
  5px from the top. Measuring where the focused element sits showed it; checking
  only that it had focus did not.

## What worked

- Comparing the same thing from two sources (Bing's clicks, our visitors) and
  dating the point where they part with `git log`.
- Building the Worker alone and running it in workerd against the live shells: the
  same URL as a Bing visitor, a direct one, our own link and Googlebot, in 20 s
  and without a site build.

## Rules

- Before opening a gate, list every request the page behind it makes.
- "Direct" traffic that jumps on a deploy day is lost referrers until shown
  otherwise.
- Re-check on 2027-01-09: visitors from Bing, DuckDuckGo and Yahoo in PostHog
  should be near Bing's own click count, and `pnpm cf:health` invocations should
  not have moved. If they jumped with no new visitors, empty the list.
