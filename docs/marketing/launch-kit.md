# Launch kit

Copy, assets and a submission list for putting Reely in front of people who are
not already searching for it. Same job as the one in the downloader repo, same
discipline: everything here is written once, and every listing pastes from it so
the product reads the same everywhere.

One constraint is not negotiable, and it is the one that decides whether a
directory moderator, a payment processor or an app-store reviewer reads this as
a product or as a piracy tool: **describe what Reely does — discovery, tracking,
and playback through a source you configure — never what a paywall loses.**

Do not paste anything below that contains "free movies", "watch full movies
free", "no subscription needed", "unlimited streaming", or the name of any
streaming service framed as something Reely replaces. The player is a
configurable external source with an in-app disclaimer; the product is the
catalog, the filters and the tracking around it. That framing is also the true
one — no provider host is checked into this repo.

**The rule covers assets, not just text.** The OG card
(`app/_og/source.tsx` → `public/opengraph-image.png`) is the single most-shared
piece of copy the product has: it is what every unfurl renders, and it was the
first gallery image on the Product Hunt draft. Until 31 Aug 2026 it read "FREE
TO STREAM / Watch movies & TV shows. Free. … no signup, no paywall" — the exact
framing the paragraph above forbids, shipping on every share while the written
copy stayed careful. It now reads "OPEN SOURCE / Find what to watch, then keep
track." Since 20 Nov 2026 it reads "MOVIE & TV TRACKER / Find what to watch. Then keep
track." over a drawn poster fan. Re-read the image, not just the file, after
`pnpm og:build`. `tests/og-card.test.ts` checks the card's words against this
rule and against the bundled font subset (`scripts/lib/og-glyphs.mjs`).

## Copy, at the lengths listings actually ask for

**Name.** Reely
**URL.** https://www.reely.space
**Repo.** https://github.com/Vette1123/movies-streaming-platform (MIT)

**Tagline, 40 chars.**
Find what to watch, then keep track

**Tagline, 60 chars.**
Discover, filter and track movies and TV — no ads, no noise

**One-liner, 100 chars.**
Open-source movie and TV discovery app on TMDB — deep filters, ⌘K search, watchlist, installable.

**Short description, 160 chars.** (also the meta description)
Discover, track and stream movies and TV shows. Trending rails, deep live-applying
filters, ⌘K search, watchlist and history. Free, open source, installable.

**Medium description, ~300 chars.**
Reely is a free, open-source movie and TV app built on the TMDB API. Browse
trending and top-rated titles, narrow them with filters that apply as you move
them (genre, rating, runtime, year, language, certification, streaming provider),
search from anywhere with ⌘K, and keep a watchlist and watch history. Installs as
a PWA.

**Long description.**
Reely is a movie and TV discovery app: it answers "what should I watch" and then
remembers what you decided.

Every title in it comes from the TMDB API. The browse pages carry a filter panel
that live-applies on a 300ms debounce — sort, tri-state genre pills (include /
exclude / off), TMDB rating, vote count, runtime, release decade or year range,
original language, age certification, and a where-to-watch provider grid with a
region picker — and every filter is in the URL, so a filtered view is a link you
can send. Detail pages carry cast, trailers, similar titles, recommendations,
collections and a season-by-season episode navigator. ⌘K opens a command palette
that searches movies and TV as you type. There is a swipeable trailer feed, a
mood picker, and a shared pick-a-film mode for two people.

Watchlist, watch history and recent searches are kept in the browser; signing in
with Google is optional, free and only there to sync them across devices. It
installs as a PWA with a hand-written service worker, offline fallback and app
shortcuts. Playback happens in-page through an external source you configure,
behind an in-app disclaimer — Reely hosts no video.

The stack is Next.js 16 (App Router, RSC, Turbopack), React 19, TypeScript 6,
Tailwind CSS 4 and shadcn/ui, shipped as a static export on Cloudflare Workers
Static Assets with one hand-written Worker for search, filtering and tail ids.
Next.js does not run in production at all. MIT licensed.

**First comment** (Product Hunt, Show HN, StartupBase — the maker comment).
I kept opening three tabs to decide on one film: one to remember what a title
was, one to check whether it was any good, and one to write down that I had
already seen it. Reely is those three tabs.

It is a TMDB-powered browser for movies and TV. The filters are the part I
actually built it for — genre pills that can exclude as well as include, rating,
vote count, runtime, decade, language, age certification and which service has
it, all applying as you move them instead of behind a Save button, and all in the
URL so a filtered list is a link. ⌘K searches from any page. A watchlist and a
watch history live in your browser; you can sign in with Google if you want them
on your phone too, and that is the only thing an account does.

Playback is in-page through an external source you configure — Reely hosts no
video, and the disclaimer says so.

The architecture is the other half of the story: it is a static export on
Cloudflare Workers Static Assets, so Next.js does not run in production. Under
the previous OpenNext deployment, 20–46% of Worker invocations were killed on
the free plan's 10ms CPU budget; after the migration that is 0.0% and p99 CPU
went from ~700ms to ~8ms. One hand-written Worker serves the API and rewrites a
fallback shell for detail ids outside the prerendered set, so a crawler cannot
tell a tail page from a baked one.

MIT: https://github.com/Vette1123/movies-streaming-platform — happy to answer
anything about the static-export migration or the filter system.

## Where to submit, in the order worth doing it

### Tier 1 — worth the effort

| Channel                              | Why                                                                                                                                                               | Needs                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| **GitHub topics + repo description** | 166 stars and 68 forks already; the repo is the strongest asset here and topics are how it gets found on GitHub itself.                                           | Repo access — done, see below  |
| **Awesome lists**                    | Permanent backlinks from repos with 10k–20k stars, and the audience is exactly the one that stars a Next.js app.                                                  | A PR each                      |
| **Google / Bing webmaster tools**    | The sitemap advertises ~14,900 URLs; the console is where you find out how many were actually taken.                                                              | Accounts                       |
| **AlternativeTo**                    | "alternative to \<tracker\>" is how this category is searched.                                                                                                    | Account                        |
| **Show HN / r/webdev / r/nextjs**    | The static-export-on-Workers migration (20–46% of invocations killed → 0.0%) is the story these audiences reward, not the app itself. Lead with the architecture. | Accounts, and each sub's rules |

### Tier 2 — cheap, low risk, small return

Product Hunt, StartupBase, SaaSHub, Indie Hackers, Uneed. All are forms; fill
them from the copy above. Every one of them asks for a claim in the owner's name
(launch date, solo founder, badge on the site) — fill the form, leave the claim.

### Not worth it

- **awesome-selfhosted** — requires a tagged release older than four months and
  disqualifies software bound to one cloud provider. Reely has no tags and is
  Cloudflare-bound.
- **enaqx/awesome-react** — the contributing note asks people not to use the list
  as an advertisement board for their own projects. It is a list of Mattermost
  and Kibana; a self-submitted app does not belong in it.
- **DevHunt** — developer tools only.
- **RunaCapital/awesome-oss-alternatives** (19.6k ★) — the criteria require "a
  private for-profit company, founded in the last 10 years". Reely is not a
  company; there is no reading of that rule it passes.
- **tortuvshin/open-apps** / openappscout.com (4.3k ★, actively curated) — the
  `stack` taxonomy is mobile-only (`flutter`, `react-native`, `ios`, `android`,
  `capacitor`, `kmp`, `tauri`). A web app has no legal value there, and their
  CONTRIBUTING says not to add a taxonomy value for a single project.
- **Axorax/awesome-free-apps** (7.6k ★) — desktop and mobile apps only; every
  entry carries 🪟/🍎/🐧 platform icons and the nearest category is video
  editors and players. A PWA does not fit the shape of the list.
- **irazasyed/awesome-cloudflare** (1.2k ★) — has no section for apps built on
  Workers. "Recipes" is a list of worker scripts you copy, mostly from 2019;
  Reely's Worker is not a recipe.
- **unicodeveloper/awesome-opensource-apps** (3.9k ★) — looked like the perfect
  fit by its description, but the README in the repo today is an unrelated
  "Awesome Python Scripts" list. Nothing to submit to.
- **Igglybuff/awesome-piracy** (26.9k ★) — the single biggest list this app
  would "fit". Do not. One row there redefines the product for every moderator,
  processor and reviewer who searches the name afterwards.

## Repo description and topics — already set

Description: "Reely — a fast, installable (PWA) movie & TV platform to discover,
track & stream films and series…"; homepage `https://www.reely.space`; 20 topics
including `nextjs`, `react-19`, `tmdb`, `cloudflare-workers`, `shadcn-ui`,
`tailwindcss`, `pwa`, `movies`, `tv-shows`. Nothing to do here.

## What the numbers say — 2026-09-01

Read this before planning another round, because it decides which channel is
worth the hours.

**Search Console, 28 days to 29 Aug 2026:** 8.4k impressions, 264 clicks, CTR
3.1%, average position **24.7** — page three. The clicks are almost entirely
brand queries: "reely movie" 40, "reely.space" 37, "reely space" 35, "reely tv" 4. The title queries bring impressions and no clicks at all — "daddy's in
trouble" 814 impressions / 2 clicks, "to the max 2026" 190 / 0, "reely" itself
2,424 / 7 (that one is a brand collision with unrelated companies). 945 queries
in total.

Two things follow. First, **people who arrive from search already know the
name**, so every listing that puts the word "Reely" in front of someone is
doing more than it looks like it is. Second, a `<title>` of `Daddy's in Trouble
(2026) | Reely` can only ever match the bare name, which is the one query IMDb
and Rotten Tomatoes already own — fixed 1 Sep, detail titles now carry the
modifiers people actually type (`— Cast, Trailer & Where to Watch`), which is
how JustWatch and Reelgood title the same pages.

**PostHog, weekly users who actually interacted** (clicked a card, played
something, searched — not pageviews, which are ~97% bots on this site): 93 →
152 → 437 → 327 → 214 → 165 across the six weeks to 30 Aug. The 2 Aug peak was
the last round of listings landing. It decays without a new event, which is the
argument for spacing launches rather than stacking them.

**The awesome-list channel is spent.** Rounds one and two took every list Reely
legitimately belongs in; what is left is either rejected for a reason recorded
above, or a sub-200-star list whose last push was 2024. Re-checked 1 Sep:
`officialrajdeepsingh/awesome-nextjs` (707 ★, active) is libraries and tools
only, no section for an app; `pluja/awesome-privacy` (19.6k ★) would be a
bad-faith entry while the site runs PostHog with session replay on. Do not open
PRs to either.

## Submission status — 2026-08-31, re-checked 2026-09-01 and 2026-12-28

**Re-check, 28 Dec 2026.** Three of five list PRs merged (awesome-nextjs,
awesome-pwa, awesome-cloudflare), awesome-no-login-web-apps is still open with no
answer, awesome-shadcn/ui was declined. Its maintainer gave two reasons, and both
apply to every future submission:

- They do not link to a site that streams films from third-party embeds, whatever
  the UI is built with. **Say in the first line that Reely plays from the title
  page**, and skip a list whose rules exclude that.
- The PR said there is no paid tier, and `/support` sells one. **Name the
  supporter plan in every submission.** An app with a paid plan is not "free".

**Re-check, 1 Sep 2026.** All five awesome-list PRs still **open**, none merged
or commented (`gh pr list --repo <x> --author Vette1123 --state all`).
AlternativeTo: still not in their search index — the submission has not cleared
review. OpenAlternative: still "preview only … not yet published", the paid
skip-the-queue upgrade still declined. Product Hunt: draft intact and scheduled
**8 Sep 2026, 12:01 AM PDT**, gallery leading with the rewritten OG card. So
nothing in this table has landed yet, and nothing in it is waiting on us — the
next moves are the two dated ones (Product Hunt 8 Sep, Peerlist Launchpad from
Mon 7 Sep) plus the three that need the owner's own hands: the Hacker News
email, the Launching Next arithmetic captcha, and a dev.to sign-in.

**Free and unused: the Product Hunt pre-launch page.** The draft is already
public at https://www.producthunt.com/products/reely and collects followers who
are notified the moment it goes live; it has 1. PH's own prompt on the page is
to open a thread in the product forum before launch day. Both are worth doing in
the week of 1–7 Sep, and both post publicly in the owner's name.

| Channel                                | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **awesome-shadcn/ui** (20.4k ★)        | **Declined 19 Sep 2026**: https://github.com/birobirobiro/awesome-shadcn-ui/pull/606 — Platforms section, alphabetical, no Date cell (their workflow stamps it).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **awesome-nextjs** (11.1k ★)           | **Merged 1 Sep 2026**: https://github.com/unicodeveloper/awesome-nextjs/pull/577 — Apps section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **awesome-cloudflare** (15.1k ★)       | **Merged by 6 Nov 2026**: https://github.com/zhuima/awesome-cloudflare/pull/218 — Others / 其他, both the Chinese and English READMEs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Product Hunt**                       | Scheduled: launch Tue 8 Sep 2026, 12:01am PT. Gallery, tagline, description, topics and the maker comment are on the draft; the date is still editable from the launch page. Deliberately a week after the downloader launch so the two do not stack. **31 Aug:** the first gallery image (which is also the social preview when the PH link is shared) was the old OG card reading "FREE TO STREAM / Watch movies & TV shows. Free. … no signup, no paywall" — replaced with the rewritten card, old one deleted. Three shoutouts added (Cloudflare Workers, Next.js, shadcn/ui), because PH says launches with shoutouts are likelier to be featured and each one also leaves a founder review on that product's page.                                                                                        |
| **AlternativeTo**                      | Submitted, pending review (their backlog is months unless you pay $5 to jump it). Listed as **Reely (Mohamed Gado)** — the form refused the bare name because an unrelated app called Reely already exists; the change note asks a moderator to rename it. Thirteen alternatives suggested (IMDb, Trakt.tv, Letterboxd, Simkl, TMDB, JustWatch, Reelgood, Playpilot, Yamtrack, Serializd, Next Episode, CineTrak, Movary) — an app with no alternatives is invisible there.                                                                                                                                                                                                                                                                                                                                     |
| **Reddit**                             | Deliberately skipped — the account is under a sitewide spam filter (see the downloader lesson).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **awesome-pwa** (4.9k ★)               | **Merged by 26 Nov 2026**: https://github.com/hemanth/awesome-pwa/pull/486 — Games and Entertainment, alphabetical. Their CI fetches every listed URL with a Chrome UA and looks for a manifest link; ours answers 200 with `rel="manifest"`, so it passes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Clone-Wars** (36.7k ★)               | PR open: https://github.com/GorvGoyl/Clone-Wars/pull/303 — "Clones and Alternatives" table, one row in alphabetical position after the existing IMDB row, listed as an **IMDB / JustWatch** alternative (never Netflix — that reads as a catalog, not a catalogue). Biggest list Reely legitimately belongs in, but the repo has not been pushed since Aug 2024 and the maintainer has an open issue asking someone to take over merging PRs, so do not expect it to land.                                                                                                                                                                                                                                                                                                                                      |
| **awesome-no-login-web-apps** (3.3k ★) | PR open: https://github.com/aviaryan/awesome-no-login-web-apps/pull/571 — bottom of **Miscellaneous**, per their "add at the bottom of the category" rule, with the PR template's three checkboxes filled. Reely qualifies without the `[Account]` tag: the watchlist, history and searches are all local, and the Google sign-in is optional sync only. List is stale (last push Apr 2024).                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **OpenAlternative**                    | Submitted (free queue): https://openalternative.co/submit/reely, as an alternative to **IMDb**. Worth it because the approved listing is auto-published into their awesome-list repo (`piotrkulpinski/open-source-alternatives`, 6.7k ★) — one form, two placements. The paid tiers ($97 / $137 / $197) only skip the review queue; declined.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **GitHub release**                     | v1.0.0 tagged and published: https://github.com/Vette1123/movies-streaming-platform/releases/tag/v1.0.0. The repo had no tags at all before this.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Peerlist**                           | Project page live: https://peerlist.io/boogado66/project/reely (100% complete — logo, two covers, five stacks, MIT repo). The weekly **Launchpad slot is used** by Masareef for week 36, so the launch itself has to be fired in week 37: Launchpad → Launch → pick Reely → Launch Project.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Launching Next**                     | Form filled and waiting in a tab, unsubmitted: it ends in an arithmetic anti-spam question, which is bot detection and not mine to answer. Type the answer and press Submit. Free listing; a $99 upgrade is offered on the next page and is not worth it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Hacker News**                        | Blocked, not skipped. `Show HN` from a fresh account bounces to /showlim: "We are temporarily restricting Show HNs because of a massive influx." The title, URL and maker comment are ready above; the fix is an email to hn@ycombinator.com from the owner, or karma on the account first. Do NOT drop the `Show HN:` prefix to get around it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Google Search Console**              | Verified as `sc-domain:reely.space`. 30.9k indexed, 48.4k not — and three real bugs behind it, all fixed and deployed 31 Aug (see `lessons/2026-08-31-search-console-said-soft-404.md`): hydration was re-applying the shells' `noindex` and a homepage canonical to every tail page (9,274 "Excluded by 'noindex'"), the tail body was 1,393 visible characters of mostly site chrome (112 Soft 404, and most of the duplicate/crawled-not-indexed buckets), and the person set churned every deploy so indexed URLs 404'd. Validation restarted on Soft 404 and noindex; the 404 bucket is deliberately NOT revalidated — its remaining samples are titles TMDB itself deleted, so a 404 is the right answer. Live test on a bucket URL after the deploy: "URL is available to Google — Page can be indexed." |
| **Bing Webmaster**                     | Already verified for reely.space, IndexNow wired. Nothing to do.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Everything else**                    | Not attempted. SaaSHub and dev.to need a signed-in session that this browser does not have; uneed.best is refused by the browser extension. Indie Hackers and StartupBase are forms; fill them from the copy above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Related: `lessons/2026-08-31-marketing-round.md`, and the downloader's own kit at
`social-media-downloader/docs/marketing/launch-kit.md` — the channel-by-channel
notes there (Reddit's spam filter, Product Hunt drafts, the file-input traps)
apply here unchanged.
