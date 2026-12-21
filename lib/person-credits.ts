import { Movie } from '@/types/movie-result'

type CastCredit = Movie & { character?: string; order?: number }
type CrewCredit = Movie & { job?: string; department?: string; order?: number }

export interface CombinedCredits {
  cast?: CastCredit[]
  crew?: CrewCredit[]
}

const TALK = 10767
const NEWS = 10763

/** A guest spot as themselves on a chat or news show, not a part they played. */
const isGuestSpot = (credit: CastCredit) =>
  Boolean(credit.genre_ids?.some((id) => id === TALK || id === NEWS)) &&
  /^(self|himself|herself|themselves)\b(?!.*\bhost\b)/i.test(
    credit.character ?? ''
  )

/**
 * TMDB returns combined credits in no useful order: a walk-on in a huge film
 * and a lead in an unknown one sit side by side. Vote count is the honest proxy
 * for "the thing this person is known for", and billing order breaks the ties.
 */
const byProminence = (a: CastCredit, b: CastCredit) => {
  const votes = (b.vote_count ?? 0) - (a.vote_count ?? 0)
  if (votes !== 0) return votes
  return (a.order ?? 999) - (b.order ?? 999)
}

/**
 * The titles a person page leads with: the job they are known for first, then
 * everything else.
 *
 * It read `cast` alone until 2026-12-21, so a composer's page listed the chat
 * shows and documentaries he appeared in and none of the films he scored.
 * Nearly half the committed people are not actors.
 */
export function personCredits(
  combined: CombinedCredits | undefined,
  department: string | undefined,
  limit: number
): Movie[] {
  const cast = combined?.cast ?? []
  const crew = combined?.crew ?? []
  const parts = cast.filter((credit) => !isGuestSpot(credit))
  const ownWork = crew.filter((credit) => credit.department === department)
  const otherWork = crew.filter((credit) => credit.department !== department)
  const groups: CastCredit[][] =
    ownWork.length > 0
      ? [ownWork, [...parts, ...otherWork]]
      : [parts, otherWork, cast]

  // A movie and a series can share an id, and a person can hold two jobs on one.
  const seen = new Set<string>()
  const credits: Movie[] = []
  for (const credit of groups.flatMap((group) =>
    [...group].sort(byProminence)
  )) {
    // No votes at all is a stub entry; a grid of those reads as a broken page.
    if (!credit?.id || !credit.vote_count) continue
    const key = `${credit.media_type}-${credit.id}`
    if (seen.has(key)) continue
    seen.add(key)
    credits.push(credit)
    if (credits.length >= limit) break
  }
  return credits
}
