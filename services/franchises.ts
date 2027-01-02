import SITEMAP_LEDGER from '@/data/sitemap-ledger.json'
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
import { ledgerIds, type SitemapLedger } from '@/lib/sitemap-ledger'

/** The franchises the build bakes a page for: those of the films it bakes. */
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

const topPopularity = ({ parts }: CollectionDetails) =>
  Math.max(0, ...(parts ?? []).map(({ popularity }) => popularity ?? 0))

/**
 * Every franchise the sitemap lists, with its films, most popular first: the
 * baked ones, and the ledger's, whose pages the Worker writes. Without those a
 * franchise lost its only link the day its films left the popular lists. One
 * that fails is left out; losing half throws, because a gutted index must not
 * ship.
 * ponytail: one page for all, 1.2 MB for 353 on 2027-01-02. Google reads 2 MB
 * and `pnpm seo:verify` fails there, so split it before 600.
 */
export async function getFranchises(): Promise<CollectionDetails[]> {
  const baked = await getFranchiseParams()
  const past = ledgerIds(SITEMAP_LEDGER as SitemapLedger, 'collection')
  const ids = [...new Set([...baked.map(({ id }) => id), ...past.map(String)])]
  const settled = await Promise.allSettled(
    ids.map((id) => getCollectionById(id))
  )
  const franchises = settled.flatMap((result) =>
    result.status === 'fulfilled' && result.value?.id ? [result.value] : []
  )
  if (!franchises.length || franchises.length < ids.length / 2) {
    throw new Error(
      `/collections: ${franchises.length} of ${ids.length} franchises loaded`
    )
  }
  return franchises.sort((a, b) => topPopularity(b) - topPopularity(a))
}
