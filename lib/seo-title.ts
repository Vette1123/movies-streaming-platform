import { siteConfig } from '@/config/site'

/**
 * What goes in `<title>`, for the pages Next does not render.
 *
 * A prerendered page gets ` | Reely` appended by the root layout's title
 * template (`app/layout.tsx`). Two places bypass that template and set the
 * title by hand — the Worker, which replaces the shell's `<title>` while
 * streaming a tail id, and `useServedMetadata`, which writes it back after
 * hydration — so without this a tail page's tab and SERP title read differently
 * from its prerendered twin. It was the last difference left between them.
 *
 * A heading that already names the site (a public profile, the lists
 * directory) is left alone rather than saying it twice.
 */
const withBrand = (heading: string) =>
  heading.includes(siteConfig.name)
    ? heading
    : `${heading} | ${siteConfig.name}`

const fits = (heading: string) => withBrand(heading).length <= TITLE_MAX

/**
 * The whole `<title>`. A film's name can fill TITLE_MAX by itself, and then the
 * site name goes, not the film's: Google prints the site name above the result.
 */
export const docTitle = (heading: string) =>
  fits(heading) ? withBrand(heading) : heading

export interface MediaTitleInput {
  title: string
  /** Release / first-air year, when TMDB has a date. */
  year?: string
  kind: 'movie' | 'series'
}

/**
 * "The Shawshank Redemption (1994)" — the name of the thing, nothing else.
 *
 * The `<h1>`, `og:title` and `twitter:title` all want exactly this: an unfurled
 * card in a chat is a poster with a name under it, not a search result. Written
 * out three times before this — lib/media-page.ts, app/media-fallback/page.tsx
 * and cloudflare/worker.js each carried the same ternary.
 */
export const mediaHeading = ({ title, year }: MediaTitleInput) =>
  year ? `${title} (${year})` : title

/**
 * What a `<title>` is FOR, which is not what an `og:title` is for.
 *
 * `<title>` is a ranking input and the clickable line of a search result, so it
 * has to carry the words people actually type. Measured in Search Console over
 * the 28 days to 29 Aug 2026: 8.4k impressions, 264 clicks, average position
 * 24.7, and the clicks were almost entirely brand queries — "reely movie" (40),
 * "reely.space" (37), "reely space" (35). The title queries brought impressions
 * and no clicks at all: "daddy's in trouble" 814 impressions / 2 clicks, "to
 * the max 2026" 190 / 0.
 *
 * A title of `Daddy's in Trouble (2026) | Reely` can only ever match the bare
 * name, which is the one query IMDb, Wikipedia and Rotten Tomatoes already own.
 * The modifiers are where a catalogue this size can compete — "where to watch
 * X", "X cast", "X seasons" — and every one of them describes something already
 * on the page. JustWatch and Reelgood title their pages the same way.
 *
 * Discovery framing only: "where to watch", never "watch free". See
 * docs/marketing/launch-kit.md — the rule covers anything rendered, and a SERP
 * title is rendered more than any asset the site ships.
 */
//
// Longest first, and only as long as the whole `<title>` stays within
// TITLE_MAX. Bing flags a title over 70 characters as "too long" (High
// severity, 2026-10-09: "My Years as the Dragon-Seeking Master (2026) —
// Seasons, Cast & Where to Watch | Reely", 91), and a SERP truncates it there
// anyway, so the modifier that does not fit is the one that gets cut — the
// name never is. "Cast" is the last to go: 566 of the top 1,000 queries over
// the 90 days to 2026-12-19 asked for a cast, 2 asked where to watch.
const TITLE_INTENTS: Record<MediaTitleInput['kind'], string[]> = {
  movie: [
    'Cast, Trailer & Where to Watch',
    'Cast & Where to Watch',
    'Cast & Trailer',
    'Cast',
  ],
  series: [
    'Seasons, Cast & Where to Watch',
    'Cast & Where to Watch',
    'Seasons & Cast',
    'Cast',
  ],
}

/** The whole `<title>`, site name included. */
export const TITLE_MAX = 70

/**
 * `trailer: false` is for a tail id: its document names no trailer, and a title
 * must not promise what the page's own HTML does not carry.
 */
export const mediaDocHeading = (
  input: MediaTitleInput & { trailer?: boolean }
) => {
  const heading = mediaHeading(input)
  const fitted = TITLE_INTENTS[input.kind]
    .filter((intent) => input.trailer !== false || !intent.includes('Trailer'))
    .map((intent) => `${heading} — ${intent}`)
    .find(fits)
  return fitted ?? heading
}

/**
 * A hub heading plus the intent people search with ("Horror Movies — Where to
 * Watch"), or the bare heading when the pair would push the whole `<title>`
 * past TITLE_MAX. The same idea as mediaDocHeading, for genre, year and
 * franchise pages: Search Console (28 days to 8 Nov 2026) shows the clicks on
 * those pages come from "<thing> where to watch / cast / trailer" queries, never
 * the bare noun, which IMDb and Wikipedia own.
 */
export const hubDocHeading = (heading: string, intent: string) => {
  const candidate = `${heading} — ${intent}`
  return fits(candidate) ? candidate : heading
}

/** A franchise page's `<title>` heading, shared with the Worker's tail path. */
export const collectionDocHeading = (name: string) =>
  hubDocHeading(name, 'Every Film in Order')

/**
 * The two rail headings on a detail page, which used to be the same eight
 * characters on every one of ~13,000 URLs.
 *
 * "Similar Movies" and "Recommended Movies" are boilerplate: they say nothing a
 * person searches for, and repeated verbatim across the catalogue they are part
 * of what makes one detail page look like a copy of the next. "Movies like Fight
 * Club" is a query with real volume that IMDb does not own the way it owns the
 * bare title, and the rail underneath it is already the answer — TMDB's
 * `similar` and `recommendations` arrive in the same `append_to_response` the
 * page renders from, so this costs no extra request and no extra CPU.
 *
 * These are `<h2>`s in components/list.tsx, and the Worker's crawler block picks
 * up nothing here — a tail page gets its body from lib/seo-facts.ts.
 */
const LIKE_NOUN: Record<MediaTitleInput['kind'], string> = {
  movie: 'Movies',
  series: 'Shows',
}

export const similarHeading = (title: string, kind: MediaTitleInput['kind']) =>
  `${LIKE_NOUN[kind]} like ${title}`

export const recommendedHeading = (title: string) => `If you liked ${title}`

// The cast section, on the prerendered page and in the Worker's tail block.
export const castHeading = (title: string) => `Cast of ${title}`

// The synopsis section on a detail page. Named for the title, like the rails
// under it, so the heading says what it is about out of context too.
export const aboutHeading = (title: string) => `About ${title}`

/**
 * A page title that already names the site, without the site name twice.
 *
 * `app/layout.tsx` sets `title.template = '%s | Reely'` and Next applies it to
 * every page title unconditionally. A page whose own title says "Reely" —
 * "Support Reely", "Your year in Reely" — therefore renders it twice, and
 * `app/mood` rendered `What's your mood? | Reely | Reely` because its layout
 * appended the suffix by hand as well. Measured on production 2026-09-01.
 *
 * `{ absolute }` is Next's own opt-out from the template. This is the same rule
 * `docTitle()` applies on the Worker path, in the one form Next understands, so
 * that a page cannot pick up the brand twice by either route.
 */
export const pageTitle = (heading: string): string | { absolute: string } =>
  docTitle(heading) === heading ? { absolute: heading } : heading
