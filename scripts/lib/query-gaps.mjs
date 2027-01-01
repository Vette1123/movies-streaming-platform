// The pure half of scripts/seo-gaps.mjs: which words do people search that the page they are
// shown never says? Ported from portfolio-v1 lib/query-gaps.ts. This site is one template over
// 100,000 titles, so it also adds the words up across pages: a word missing from forty pages is
// a sentence the template lacks, and that is the finding worth acting on.

/** @typedef {{ page: string, query: string, impressions: number, position: number }} GapRow */
/** @typedef {{ page: string, impressions: number, queries: (GapRow & { missing: string[] })[] }} Gap */

/** Words that say nothing about what a page must cover. */
const STOP = new Set(
  'the and for with from can are was were will you your how what why when who does did not all reely online free'.split(
    ' '
  )
)
/** Deeper than this the engine was only trying the page out. */
export const MAX_POSITION = 40

const fold = (text) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')

/** Digits and other scripts glued to a word are words of their own: "stars2026", "gunshot泰剧". */
const words = (text) =>
  fold(text).match(/\p{N}+|\p{Script=Latin}+|[^\P{L}\p{Script=Latin}]+/gu) ?? []

/** Without the English plural and verb endings, so "concubine's" answers "concubine". */
const stem = (word) => word.replace(/(?<=...)(?:ies|es|s|ing|ed|e)$/, '')

/** The word as written and its stem. */
const forms = (word) => [word, stem(word)]

const ENTITIES = { amp: '&', quot: '"', lt: '<', gt: '>', nbsp: ' ' }
const decode = (text) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/g, (_, name) => ENTITIES[name] ?? ' ')

/** What a crawler that runs no scripts reads: text, title and description. */
export function pageWords(html) {
  const description =
    html.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? ''
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
  return new Set(words(decode(`${text} ${description}`)).flatMap(forms))
}

/** Query words the page never says. Two words the page writes as one count as said. */
export function missingWords(query, page) {
  const list = words(query)
  const said = (word, i) =>
    [word, `${list[i - 1] ?? ''}${word}`, `${word}${list[i + 1] ?? ''}`]
      .flatMap(forms)
      .some((form) => page.has(form))
  return [
    ...new Set(
      list.filter((w, i) => w.length > 2 && !STOP.has(w) && !said(w, i))
    ),
  ]
}

const bySeen = (a, b) => b.impressions - a.impressions

/**
 * Pages with unanswered words, most seen first. A page whose text is unknown is left out.
 * @param {GapRow[]} rows
 * @param {Map<string, Set<string>>} text
 * @returns {Gap[]}
 */
export function queryGaps(rows, text) {
  /** @type {Map<string, Gap>} */
  const gaps = new Map()
  for (const row of rows) {
    const page = text.get(row.page)
    if (!page || row.position > MAX_POSITION) continue
    const missing = missingWords(row.query, page)
    if (!missing.length) continue
    const gap = gaps.get(row.page) ?? {
      page: row.page,
      impressions: 0,
      queries: [],
    }
    gap.impressions += row.impressions
    gap.queries.push({ ...row, missing })
    gaps.set(row.page, gap)
  }
  return [...gaps.values()]
    .map((g) => ({ ...g, queries: g.queries.sort(bySeen) }))
    .sort(bySeen)
}

/**
 * The same gaps by word: what the template never says. Most pages first, since one page's word
 * is usually a name and forty pages' word is a kind of question.
 * @param {Gap[]} gaps
 */
export function wordGaps(gaps) {
  /** @type {Map<string, { word: string, pages: Set<string>, impressions: number, example: string }>} */
  const byWord = new Map()
  for (const { page, queries } of gaps)
    for (const { query, impressions, missing } of queries)
      for (const word of missing) {
        const seen = byWord.get(word) ?? {
          word,
          pages: new Set(),
          impressions: 0,
          example: query,
        }
        seen.pages.add(page)
        seen.impressions += impressions
        byWord.set(word, seen)
      }
  return [...byWord.values()]
    .map(({ pages, ...w }) => ({ ...w, pages: pages.size }))
    .sort((a, b) => b.pages - a.pages || b.impressions - a.impressions)
}
