import { joinNames } from '@/lib/genre-intro'

const TOP = 5

/**
 * The visible intro on a year page: the titles it lists, then the shared line.
 * Only the year used to differ between 70-odd pages. No names (TMDB failed at
 * build, or a year with nothing yet) leaves the shared line alone.
 */
export const yearIntro = (
  year: string,
  bodyPlural: string,
  titles: string[],
  description: string
): string => {
  const top = titles.filter(Boolean).slice(0, TOP)
  if (top.length < 2) return description
  return `The most voted ${bodyPlural} of ${year} are ${joinNames(top)}. ${description}`
}
