import {
  getAllTimeTopRatedMovies,
  getCollectionById,
  getLatestTrendingMovies,
  getMovieDetailsById,
  getPopularMovies,
} from '@/services/movies'

import type { CollectionDetails } from '@/types/collection'
import {
  buildCollectionStaticParams,
  buildMediaStaticParams,
} from '@/lib/media-page'

/**
 * The franchises the build bakes a page for, most popular first. Both
 * /collection/[id] and the /collections index read it, so the index lists the
 * pages the build makes.
 */
export const getFranchiseParams = () =>
  buildCollectionStaticParams(
    () =>
      buildMediaStaticParams({
        popular: getPopularMovies,
        topRated: getAllTimeTopRatedMovies,
        trending: getLatestTrendingMovies,
      }),
    getMovieDetailsById
  )

/**
 * The same franchises with their films. Each request is the one that
 * franchise's own page makes, so the build's fetch cache answers it. One that
 * fails is left out; losing half throws, because a gutted index must not ship.
 */
export async function getFranchises(): Promise<CollectionDetails[]> {
  const params = await getFranchiseParams()
  const settled = await Promise.allSettled(
    params.map(({ id }) => getCollectionById(id))
  )
  const franchises = settled.flatMap((result) =>
    result.status === 'fulfilled' && result.value?.id ? [result.value] : []
  )
  if (!franchises.length || franchises.length < params.length / 2) {
    throw new Error(
      `/collections: ${franchises.length} of ${params.length} franchises loaded`
    )
  }
  return franchises
}
