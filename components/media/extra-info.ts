import { MovieDetails } from '@/types/movie-details'
import { SeriesDetails } from '@/types/series-details'
import { countryHub } from '@/lib/countries'
import { languageName, longDate } from '@/lib/seo-facts'
import { convertMinutesToHours, moneyFormatter } from '@/lib/utils'

const regions = new Intl.DisplayNames(['en'], { type: 'region' })

// "Thailand", linked to its hub, where the page used to print "TH". A title
// whose first country has no hub gets the names, unlinked.
const countryRow = (type: 'movie' | 'tv', codes: string[] = []) => {
  const hub = countryHub(type, codes[0])
  return hub
    ? { name: 'Original Country', value: hub.name, href: hub.href }
    : {
        name: 'Original Country',
        value: codes
          .filter(Boolean)
          .map((code) => regions.of(code))
          .join(', '),
      }
}

export const movieExtraInfoFormatter = (
  movie: MovieDetails,
  director: string | undefined
) => [
  {
    name: 'Runtime',
    value: convertMinutesToHours(movie?.runtime),
  },
  {
    name: 'Status',
    value: movie?.status,
  },
  countryRow('movie', movie?.origin_country),
  {
    name: 'Original Language',
    value: languageName(movie),
  },
  {
    name: 'Budget',
    value: moneyFormatter(movie?.budget),
  },
  {
    name: 'Revenue',
    value: moneyFormatter(movie?.revenue),
  },
  ...(director ? [{ name: 'Director', value: director, isLink: true }] : []),
]

/**
 * The rows worth a line: TMDB leaves `last_air_date` null on a running show,
 * `origin_country` empty on many titles and `overview` blank on new ones, and
 * a label over nothing reads as a broken page.
 */
export const filledInfoRows = <T extends { value: unknown }>(rows: T[]) =>
  rows.filter(
    (row) =>
      row.value !== null &&
      row.value !== undefined &&
      String(row.value).trim() !== ''
  )

export const seriesExtraInfoFormatter = (
  series: SeriesDetails,
  director: string | undefined
) => [
  {
    name: 'First Air Date',
    value: longDate(series?.first_air_date),
  },
  {
    name: 'Last Air Date',
    value: longDate(series?.last_air_date),
  },
  {
    name: 'Status',
    value: series?.status,
  },
  countryRow('tv', series?.origin_country),
  {
    name: 'Original Language',
    value: languageName(series),
  },
  {
    name: 'Number of Seasons',
    value: series?.number_of_seasons,
  },
  {
    name: 'Number of Episodes',
    value: series?.number_of_episodes,
  },
  ...(director
    ? [
        {
          name: 'Director',
          value: director,
          isLink: true,
        },
      ]
    : []),
  ...(series?.created_by?.length
    ? [
        {
          name: 'Created By',
          value: series?.created_by?.map((creator) => creator.name).at(0),
          isLink: true,
        },
      ]
    : []),
]
