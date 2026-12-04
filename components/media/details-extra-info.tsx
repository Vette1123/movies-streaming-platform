import React from 'react'

import { MovieDetails } from '@/types/movie-details'
import type { TitleProse } from '@/lib/title-prose'
import { DetailsExtraInfoLayout } from '@/components/media/details-extra-info-layout'
import { movieExtraInfoFormatter } from '@/components/media/extra-info'

export const DetailsExtraInfo = ({
  movie,
  director,
  prose,
}: {
  movie: MovieDetails
  director: string | undefined
  prose?: TitleProse
}) => {
  return (
    <DetailsExtraInfoLayout
      title={movie.title}
      overview={movie.overview}
      genres={movie.genres}
      mediaType="movie"
      extraInfo={movieExtraInfoFormatter(movie, director)}
      prose={prose}
    />
  )
}
