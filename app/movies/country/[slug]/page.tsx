import { Metadata } from 'next'

import {
  countryMetadata,
  CountryPage,
  countryStaticParams,
} from '@/components/media/country-page'
import { MOVIE_YEAR_PAGE_CONFIG } from '@/components/media/year-page'

// Static and closed, like the genre and year routes: every country in
// config/countries.json is prebuilt, and an unknown one is a static 404.
export const revalidate = false
export const dynamicParams = false

interface CountryPageProps {
  params: Promise<{ slug: string }>
}

export function generateStaticParams() {
  return countryStaticParams()
}

export async function generateMetadata({
  params,
}: CountryPageProps): Promise<Metadata> {
  const { slug } = await params
  return countryMetadata(MOVIE_YEAR_PAGE_CONFIG, slug)
}

export default async function MoviesByCountryPage({
  params,
}: CountryPageProps) {
  const { slug } = await params
  return <CountryPage config={MOVIE_YEAR_PAGE_CONFIG} slug={slug} />
}
