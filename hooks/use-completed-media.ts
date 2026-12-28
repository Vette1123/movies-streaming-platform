import { useCallback } from 'react'

import { MovieDetails } from '@/types/movie-details'
import {
  buildWatchedItem,
  useLocalStorage,
  WatchedItem,
} from '@/hooks/use-local-storage'

// Deliberately a SEPARATE localStorage key from `watchedItems` and `watchlist`.
// "completed" means the user has actually FINISHED a movie/episode — the green
// checkmark reads from this set only. `watchedItems` is play-start / continue-
// watching and `watchlist` is want-to-watch; neither implies "watched to the
// end". Keeping completion apart means pressing play never fakes a checkmark
// (the player is a cross-origin embed we can't observe, so completion is either
// confirmed manually or inferred from a later episode playing — see
// markEpisodesCompleted). Mirrors the rationale in use-watchlist.ts.
const COMPLETED_KEY = 'completedItems'

// Enough series/episode context to persist one entry PER episode. Movies store a
// single entry keyed on id; episodes store one per (id, season, episode).
export interface EpisodeCompletionMeta {
  showId: number
  season: number
  episode: number
  seriesName: string
  overview: string
  backdrop_path: string
  poster_path: string
}

interface CompletedMediaHookResult {
  completedItems: WatchedItem[]
  isMovieCompleted: (id: number) => boolean
  isEpisodeCompleted: (
    showId: number,
    season: number,
    episode: number
  ) => boolean
  toggleMovieCompleted: (movie: MovieDetails) => void
  toggleEpisodeCompleted: (meta: EpisodeCompletionMeta) => void
  /** Returns the ones it added, so the caller can offer to take them back. */
  markEpisodesCompleted: (
    metas: EpisodeCompletionMeta[]
  ) => EpisodeCompletionMeta[]
  unmarkEpisodes: (metas: EpisodeCompletionMeta[]) => void
}

/** The list without these episodes, and with everything else untouched. */
export const withoutEpisodes = (
  items: WatchedItem[],
  metas: EpisodeCompletionMeta[]
): WatchedItem[] =>
  items.filter(
    (item) =>
      item.type !== 'series' ||
      !metas.some(
        (meta) =>
          item.id === meta.showId &&
          item.season === meta.season &&
          item.episode === meta.episode
      )
  )

const episodeToItem = (meta: EpisodeCompletionMeta): WatchedItem => {
  const now = new Date().toISOString()
  return {
    id: meta.showId,
    type: 'series',
    title: meta.seriesName,
    overview: meta.overview,
    backdrop_path: meta.backdrop_path,
    poster_path: meta.poster_path,
    season: meta.season,
    episode: meta.episode,
    added_at: now,
    modified_at: now,
  }
}

export function useCompletedMedia(): CompletedMediaHookResult {
  const [completedItems, setCompletedItems] = useLocalStorage(COMPLETED_KEY, [])

  const isMovieCompleted = useCallback(
    (id: number) =>
      completedItems.some((item) => item.type === 'movie' && item.id === id),
    [completedItems]
  )

  const isEpisodeCompleted = useCallback(
    (showId: number, season: number, episode: number) =>
      completedItems.some(
        (item) =>
          item.type === 'series' &&
          item.id === showId &&
          item.season === season &&
          item.episode === episode
      ),
    [completedItems]
  )

  const toggleMovieCompleted = useCallback(
    (movie: MovieDetails) => {
      if (isMovieCompleted(movie.id)) {
        setCompletedItems(
          completedItems.filter(
            (item) => !(item.type === 'movie' && item.id === movie.id)
          )
        )
        return
      }
      setCompletedItems([...completedItems, buildWatchedItem(movie)])
    },
    [completedItems, isMovieCompleted, setCompletedItems]
  )

  const toggleEpisodeCompleted = useCallback(
    (meta: EpisodeCompletionMeta) => {
      if (isEpisodeCompleted(meta.showId, meta.season, meta.episode)) {
        setCompletedItems(withoutEpisodes(completedItems, [meta]))
        return
      }
      setCompletedItems([...completedItems, episodeToItem(meta)])
    },
    [completedItems, isEpisodeCompleted, setCompletedItems]
  )

  // Bulk-add without duplicating existing entries. Used to auto-mark the episodes
  // that came before the one a user just started — the practical stand-in for
  // real completion tracking, which the opaque streaming iframe can't provide.
  const markEpisodesCompleted = useCallback(
    (metas: EpisodeCompletionMeta[]) => {
      const additions = metas.filter(
        (meta) => !isEpisodeCompleted(meta.showId, meta.season, meta.episode)
      )
      if (additions.length)
        setCompletedItems([...completedItems, ...additions.map(episodeToItem)])
      return additions
    },
    [completedItems, isEpisodeCompleted, setCompletedItems]
  )

  // Reads the list as it is now: an Undo is pressed seconds after the render
  // that offered it, and a tick made in between must survive.
  const unmarkEpisodes = useCallback(
    (metas: EpisodeCompletionMeta[]) =>
      setCompletedItems((current) => withoutEpisodes(current, metas)),
    [setCompletedItems]
  )

  return {
    completedItems,
    isMovieCompleted,
    isEpisodeCompleted,
    toggleMovieCompleted,
    toggleEpisodeCompleted,
    markEpisodesCompleted,
    unmarkEpisodes,
  }
}
