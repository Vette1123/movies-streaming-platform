// Do the sitemap files that came back belong to one build? Minutes after a
// deploy the edge can still answer one section file from the build before it,
// so `pnpm seo:verify` saw 6,193 undated pages and 965 duplicates (2026-12-22)
// that were gone on the next run. Pure, so the rule is tested.

const DATED_PAGE =
  /<loc>[^<]+\/(?:movies|tv-shows|collection|person)\/\d+<\/loc>/

/** @param {string[]} files the XML of each section file */
export function sitemapFacts(files) {
  const entries = files.flatMap(
    (part) => part.match(/<url>[\s\S]*?<\/url>/g) ?? []
  )
  const dated = entries
    .filter((entry) => DATED_PAGE.test(entry))
    .map((entry) => ({
      series: /<loc>[^<]+\/tv-shows\//.test(entry),
      day: /<lastmod>([^<]+)</.exec(entry)?.[1],
    }))
  const daysOf = (series) => [
    ...new Set(
      dated.filter((page) => page.series === series).map((page) => page.day)
    ),
  ]
  const locs = files.flatMap((part) =>
    [...part.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
  )
  return {
    locs,
    titles: dated.length,
    undated: dated.filter((page) => !page.day).length,
    // Series pages have a day of their own (SERIES_PAGES_CHANGED_AT).
    seriesDays: daysOf(true),
    otherDays: daysOf(false),
    dupes: locs.length - new Set(locs).size,
  }
}

/** True when the files disagree with each other, as two builds do. */
export const mixedBuilds = ({ undated, seriesDays, otherDays, dupes }) =>
  undated > 0 || seriesDays.length > 1 || otherDays.length > 1 || dupes > 0
