import { Metadata } from 'next'
import { getFranchises } from '@/services/franchises'

import { siteConfig } from '@/config/site'
import { SITE_CARD } from '@/lib/og/share-image'
import { withSiteSocial } from '@/lib/page-metadata'
import { itemListJsonLd, JsonLd, PageBreadcrumb } from '@/lib/structured-data'
import { apiConfig } from '@/lib/tmdbConfig'
import { FranchiseTile } from '@/components/collection/franchise-tile'
import { HUB_TILE_GRID } from '@/components/media/hub-tile'

export const revalidate = 86400

const TITLE = 'Movie franchises in order'
const DESCRIPTION =
  'Movie franchises on Reely, most popular first: how many movies each one has, the years they span, and every movie in release order with its year and rating.'

export const metadata: Metadata = withSiteSocial({
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/collections' },
  openGraph: {
    images: SITE_CARD,
    title: `${TITLE} on ${siteConfig.name}`,
    description: DESCRIPTION,
    url: `${siteConfig.websiteURL}/collections`,
  },
})

/**
 * The index that keeps the franchise pages from being orphans, as /people does
 * for person pages. They were linked only from their own films and the sitemap,
 * and Google had crawled 35 of 57 without indexing them (2027-01-02).
 */
const CollectionsPage = async () => {
  const franchises = await getFranchises()

  return (
    <main className="container py-20 lg:py-32">
      <PageBreadcrumb name="Movie franchises" url="/collections" />
      <JsonLd
        data={itemListJsonLd(
          franchises.map(({ id, name, poster_path }) => ({
            id,
            name,
            path: `/collection/${id}`,
            image: poster_path ? apiConfig.crawlerImage(poster_path) : null,
          })),
          { name: TITLE, url: '/collections' }
        )}
      />

      <div className="mb-8 space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-balance lg:text-4xl">
          {TITLE}
        </h1>
        <p className="max-w-2xl text-muted-foreground">{DESCRIPTION}</p>
      </div>

      <ul className={HUB_TILE_GRID}>
        {franchises.map((franchise) => (
          <li key={franchise.id}>
            <FranchiseTile franchise={franchise} />
          </li>
        ))}
      </ul>
    </main>
  )
}

export default CollectionsPage
