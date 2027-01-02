// Do the sitemap files that came back belong to one build? Minutes after a
// deploy the edge can still answer one section file from the build before it,
// so `pnpm seo:verify` saw 6,193 undated pages and 965 duplicates (2026-12-22)
// that were gone on the next run. Pure, so the rule is tested.

/** The pages that share one hand-typed day (lib/sitemap-ledger.ts), by folder. */
const KINDS = {
  movies: 'films and people',
  person: 'films and people',
  'tv-shows': 'series',
  collection: 'franchises',
}
const DATED_PAGE = new RegExp(
  `<loc>[^<]+/(${Object.keys(KINDS).join('|')})/\\d+</loc>`
)

/** @param {string[]} files the XML of each section file */
export function sitemapFacts(files) {
  const entries = files.flatMap(
    (part) => part.match(/<url>[\s\S]*?<\/url>/g) ?? []
  )
  const dated = entries.flatMap((entry) => {
    const folder = DATED_PAGE.exec(entry)?.[1]
    if (!folder) return []
    return { kind: KINDS[folder], day: /<lastmod>([^<]+)</.exec(entry)?.[1] }
  })
  const daysOf = (kind) => [
    ...new Set(
      dated.filter((page) => page.kind === kind).map((page) => page.day)
    ),
  ]
  const locs = files.flatMap((part) =>
    [...part.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
  )
  return {
    locs,
    titles: dated.length,
    undated: dated.filter((page) => !page.day).length,
    /** @type {Record<string, (string | undefined)[]>} */
    days: Object.fromEntries(
      [...new Set(Object.values(KINDS))].map((kind) => [kind, daysOf(kind)])
    ),
    dupes: locs.length - new Set(locs).size,
  }
}

/** True when the files disagree with each other, as two builds do. */
export const mixedBuilds = ({ undated, days, dupes }) =>
  undated > 0 || dupes > 0 || Object.values(days).some((day) => day.length > 1)
