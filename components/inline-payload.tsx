'use client'

import { keepPayload } from '@/lib/inline-payload'

/**
 * Data a prerendered page would otherwise ask a gated API for
 * (lib/inline-payload.ts). Kept while rendering, not in an effect: the query
 * that reads it starts as its own component mounts.
 */
export const InlinePayload = ({
  path,
  data,
}: {
  path: string
  data: unknown
}) => {
  keepPayload(path, data)
  return null
}
