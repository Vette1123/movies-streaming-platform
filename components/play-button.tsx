'use client'

import React from 'react'
import { CalendarDays } from 'lucide-react'

import { EpisodeDetails } from '@/types/episode'
import { MovieDetails } from '@/types/movie-details'
import { SeriesDetails } from '@/types/series-details'
import { afterNextPaint } from '@/lib/after-paint'
import { unairedTarget } from '@/lib/airing'
import { buildMediaEventBase, trackMediaPlayed } from '@/lib/analytics'
import { getMediaTitle } from '@/lib/media'
import { playCue } from '@/lib/play-cue'
import { notePlayForSupportNudge } from '@/lib/support-nudge'
import { sayWhenItAirs } from '@/lib/unaired-toast'
import { cn } from '@/lib/utils'
import { useMounted } from '@/hooks/use-mounted'
import { readSeasonEpisodeParams } from '@/hooks/use-search-params'
import { useWatchedMedia } from '@/hooks/use-watched-media'
import { heroWatchButton } from '@/components/ui/hero-action-button'
import { Icons } from '@/components/icons'

interface PlayButtonProps {
  onClick: () => void
  media: MovieDetails & SeriesDetails
  // Series only: the episode this click will actually start — continue-watching
  // or the ?season/?episode the page was opened on. Drives both the event and
  // the watch-history write.
  target?: { season: number; episode: number } | null
  // The target came from stored progress, not from the URL.
  isResume?: boolean
  // ...and that stored episode was finished, so this one starts from the top.
  isNext?: boolean
  // The target's season, once loaded: it knows which episodes are out.
  seasonEpisodes?: EpisodeDetails[]
  className?: string
}

// The hero click is the ONLY tracker of a resume play: SeriesDetailsHero mirrors
// the target into ?season/?episode right after, and startPlayback there skips
// re-tracking the episode already playing.
export function PlayButton({
  onClick,
  media,
  target,
  isResume,
  isNext,
  seasonEpisodes,
  className,
}: PlayButtonProps) {
  const { handleWatchMedia } = useWatchedMedia()
  const mounted = useMounted()
  const isMovie = 'title' in media && !!media.title

  // The press paints first; the player swap runs after it (lib/after-paint.ts),
  // which took the tap out of the frame INP measures.
  const handleClick = () => {
    // Read at click time, not via useSearchParams during render — the hook
    // would force this whole route to client-side render (see use-search-params).
    const params = readSeasonEpisodeParams()
    afterNextPaint(() => startPlay(params))
  }

  const startPlay = ({
    seasonQueryINT,
    episodeQueryINT,
  }: ReturnType<typeof readSeasonEpisodeParams>) => {
    // `??`: a special is season 0, and read as season 1 it was held back.
    const season = target?.season ?? (seasonQueryINT || 1)
    const episode = target?.episode ?? (episodeQueryINT || 1)
    // The same answer as its card in the episode list, and as little started.
    const unaired = isMovie
      ? null
      : unairedTarget(media, { season, episode }, seasonEpisodes)
    if (unaired) {
      sayWhenItAirs(episode, unaired)
      return
    }
    notePlayForSupportNudge()
    trackMediaPlayed({
      ...buildMediaEventBase(media, isMovie ? 'movie' : 'tv'),
      ...(isMovie ? {} : { season, episode, is_resume: Boolean(isResume) }),
    })
    handleWatchMedia(media, target ? { season, episode } : undefined)
    onClick()
  }

  // Said on the button too, not only after the press. Once mounted: "tomorrow"
  // is the viewer's calendar, and the built HTML has none.
  const aim = target ?? { season: 1, episode: 1 }
  const unaired =
    mounted && !isMovie ? unairedTarget(media, aim, seasonEpisodes) : null
  const cue = playCue({
    title: getMediaTitle(media) || 'now',
    target: unaired ? aim : target,
    isResume,
    isNext,
    // The date belongs to an earlier episode: the toast says which.
    airs: unaired?.behind ? 'Not out yet' : unaired?.label,
  })
  const Icon = unaired ? CalendarDays : Icons.watch

  return (
    <button
      type="button"
      data-tv-start
      onClick={handleClick}
      // The visible text says which episode; the name adds the title and spells
      // the numbers out. Both start with the same verb (see lib/play-cue.ts).
      aria-label={cue.label}
      // The same pill as the homepage hero's Watch Now (heroWatchButton), so a
      // title looks like one product on both pages. It used to be a bare round
      // play glyph whose only words were in its aria-label: a series page
      // never SHOWED that it would resume S2 · E3 rather than start the pilot.
      //
      // The accent, not a literal colour: watchNow pairs --primary-fill with
      // --primary-foreground, the pair the token comment in styles/globals.css
      // says holds AA across every supporter palette.
      className={cn(
        heroWatchButton,
        'active:scale-[0.97] motion-reduce:transition-none',
        className
      )}
    >
      <Icon className="mr-2 shrink-0" aria-hidden />
      <span className="text-balance tabular-nums">{cue.text}</span>
    </button>
  )
}
