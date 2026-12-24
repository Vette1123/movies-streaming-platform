'use client'

import { useState } from 'react'

interface Asked {
  data: unknown
  error: unknown
  errorUpdatedAt: number
}

/** Null when there is something to draw, or when nothing has failed yet. */
export const errorToShow = (
  { data, error, errorUpdatedAt }: Asked,
  last: unknown
): unknown => {
  if (data !== undefined || errorUpdatedAt === 0) return null
  return error ?? last
}

/**
 * The error a page with no data should be showing, a retry included.
 *
 * TanStack forgets the error of a query with no data the moment it asks again.
 * A page that reads `isError` then swaps the button somebody just pressed for a
 * skeleton: keyboard focus drops to the top of the page, and "Trying…" is never
 * seen.
 */
export function useShownError(query: Asked): unknown {
  const [last, setLast] = useState<unknown>(null)
  if (query.error && query.error !== last) setLast(query.error)
  return errorToShow(query, last)
}
