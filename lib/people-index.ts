import type { PersonSummary } from '@/services/people'

/**
 * How many people the hub shows as portraits. The rest are names in the A–Z
 * list under them.
 *
 * Every person used to be a portrait tile, about 1.9 KB of HTML each, and the
 * set only grows: at 1,558 people the page was 2,960 KB (2026-12-23). Google
 * reads the first 2 MB of a page, so the links in the last third did not exist
 * for it. A name costs about 0.4 KB.
 */
export const PORTRAITS = 360

const OTHER = '#'

/** "Élodie" files under E; a name that starts with no Latin letter under "#". */
export const initialOf = (name: string): string => {
  const first = name.trim().normalize('NFD').charAt(0).toUpperCase()
  return /[A-Z]/.test(first) ? first : OTHER
}

export interface InitialGroup<T> {
  initial: string
  people: T[]
}

/** A to Z, then "#", each sorted by name. Letters nobody has are left out. */
export function groupByInitial<T extends Pick<PersonSummary, 'name'>>(
  people: T[]
): InitialGroup<T>[] {
  const groups = Map.groupBy(people, (person) => initialOf(person.name))
  const order = (initial: string) => (initial === OTHER ? '~' : initial)
  return [...groups]
    .sort(([a], [b]) => (order(a) < order(b) ? -1 : 1))
    .map(([initial, members]) => ({
      initial,
      people: members.toSorted((a, b) => a.name.localeCompare(b.name, 'en')),
    }))
}
