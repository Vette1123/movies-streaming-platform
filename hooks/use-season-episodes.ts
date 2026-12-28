import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'

import { SeasonDetails } from '@/types/season-details'
import { getSeasonEpisodesApi } from '@/lib/api-client'
import { readInlinePayload, seasonPayloadPath } from '@/lib/inline-payload'

// ONE query definition for a season's episode list, shared by the season
// navigator and the hero's continue-watching caption. Identical query key +
// fetcher means TanStack de-duplicates them into a SINGLE /api/season-details call —
// naming the resume episode in the hero costs no extra TMDB subrequest, which
// matters against the free-plan 50-subrequests/invocation cap.
export const seasonEpisodesQuery = (
  seriesId?: number,
  season?: string | number,
  keepPrevious = true
) =>
  queryOptions({
    // String() so a numeric season (hero) and a string season (navigator) hash
    // to the same key instead of fetching the same list twice.
    queryKey: ['season-episodes', seriesId, String(season)],
    // No local try/catch reporting: the app-wide QueryCache.onError in
    // QueryProvider already reports every query that fails after its retries
    // are exhausted — ONCE — with the query_key (['season-episodes', id,
    // season]) carrying the identity. Reporting here too fired on every retry
    // attempt (4× per real failure), inflating the counts in PostHog.
    // The opening season is written into the page (lib/inline-payload.ts).
    queryFn: async () => {
      const seasonDetails =
        readInlinePayload<SeasonDetails>(
          seasonPayloadPath(Number(seriesId), String(season))
        ) ?? (await getSeasonEpisodesApi(Number(seriesId), String(season)))
      return seasonDetails?.episodes ?? []
    },
    enabled: Boolean(seriesId) && Boolean(season),
    // Keep the previous season's episodes on screen while the next season
    // loads, so switching seasons never flashes an empty list. Only for a
    // season somebody picked: the page jumping to where they left off has no
    // list they were reading, and season 1's cards (already in the page) would
    // stand under "Season 3" with "Continue" on the wrong episode.
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    // No `retry` of its own: QueryProvider's retries a hiccup and never a 4xx.
    // The one that was here sent a refused security check four times over.
    staleTime: 5 * 60 * 1000,
  })

export const useSeasonEpisodes = (
  seriesId?: number,
  season?: string | number,
  keepPrevious?: boolean
) => {
  const {
    data: episodes,
    isLoading: isEpisodesLoading,
    isPlaceholderData,
    isError,
    refetch,
  } = useQuery(seasonEpisodesQuery(seriesId, season, keepPrevious))

  return {
    episodes,
    isEpisodesLoading,
    /*
     * The list on screen belongs to the PREVIOUS season.
     *
     * `keepPreviousData` stops a season switch flashing an empty panel, and it
     * also means `isLoading` is false the whole time the new season is in
     * flight — so the navigator showed one season's episodes under another
     * season's name with nothing moving. That is what the rage clicks on
     * "Season 1" were: a picker that had already changed above a list that had
     * not. Callers dim the stale list instead of pretending it is current.
     */
    isSeasonStale: isPlaceholderData,
    /*
     * The request gave up after its retries. Without this the panel drew "No
     * episodes found for this season yet", which blames the show for a failure
     * that was ours — roughly a third of /api/season-details calls did not
     * answer over 24h.
     */
    isEpisodesError: isError,
    retryEpisodes: refetch,
  }
}
