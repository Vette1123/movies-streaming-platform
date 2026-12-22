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
  const dates = entries
    .filter((entry) => DATED_PAGE.test(entry))
    .map((entry) => /<lastmod>([^<]+)</.exec(entry)?.[1])
  const locs = files.flatMap((part) =>
    [...part.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
  )
  return {
    locs,
    titles: dates.length,
    undated: dates.filter((date) => !date).length,
    days: [...new Set(dates)],
    dupes: locs.length - new Set(locs).size,
  }
}

/** True when the files disagree with each other, as two builds do. */
export const mixedBuilds = ({ undated, days, dupes }) =>
  undated > 0 || days.length > 1 || dupes > 0
