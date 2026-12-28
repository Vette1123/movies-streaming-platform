'use client'

import React from 'react'

import { SeriesDetails } from '@/types/series-details'
import { seasonMeta, seasonPlaceholder, seasonTabsOf } from '@/lib/season-tabs'
import { cn } from '@/lib/utils'
import { useEpisodeHandler } from '@/hooks/use-episode-handler'
import { useSeriesProgress } from '@/hooks/use-series-progress'
import { Episodes, EpisodeSkeletons } from '@/components/series/episodes'
import {
  EPISODES_PANEL_ID,
  SeasonsSelector,
  seasonTabId,
  TAB_PILL,
  tabRow,
} from '@/components/series/selector'

const META_LINE = 'mt-3 text-sm text-muted-foreground tabular-nums'
const EPISODES_PANEL = 'mt-5 sm:mt-6'

// What the Suspense boundary renders into the HTML while the subtree hydrates:
// the season selector reads ?season during render, which under a static
// prerender bails this boundary to CSR. Same shapes as the real thing — a row
// of season pills over the episode skeletons — so it reads as loading, not as
// a different layout that then swaps out.
export const SeasonNavigatorFallback = ({
  series,
}: {
  series: SeriesDetails
}) => {
  const tabs = seasonTabsOf(series?.seasons)
  const first = tabs[0]
  return (
    <div aria-hidden>
      {/* The real labels, unseen: a long show wraps to several rows on a wide
          screen, and only its own words are as wide as its own words. */}
      <div className={cn(tabRow(tabs.length), 'animate-pulse')}>
        {tabs.map((tab) => (
          <span
            key={tab.season}
            className={cn(TAB_PILL, 'bg-muted/50 text-transparent')}
          >
            {tab.label}
          </span>
        ))}
      </div>
      {seasonMeta(first) ? (
        <p className={META_LINE}>{seasonMeta(first)}</p>
      ) : null}
      <div className={EPISODES_PANEL}>
        <EpisodeSkeletons {...seasonPlaceholder(first?.episodeCount)} />
      </div>
    </div>
  )
}

/**
 * Season tabs over the season's episodes, full width, directly under the hero.
 *
 * It used to be a 288px column at the far end of the synopsis row: below the
 * fold on a laptop, and on a phone ~5000px down, after the synopsis, the facts,
 * eight cast portraits and the poster. On the page whose whole point is picking
 * an episode, the picker was the last thing on it. The section and its heading
 * live in SeriesDetailsContent (server-rendered, so the heading is in the HTML
 * even while this hydrates); this is the interactive part.
 */
export const SeasonNavigator = ({ series }: { series: SeriesDetails }) => {
  const { resume } = useSeriesProgress(series)
  // Opens on the season the user is actually part-way through instead of
  // always season 1 (a ?season deep-link or a manual pick still wins).
  const {
    selectSeason,
    episodes,
    selectedSeason,
    isEpisodesLoading,
    isSeasonStale,
    isEpisodesError,
    retryEpisodes,
  } = useEpisodeHandler(series?.id, resume?.season)
  const tab = React.useMemo(
    () =>
      seasonTabsOf(series?.seasons).find(
        ({ season }) => String(season) === selectedSeason
      ),
    [series?.seasons, selectedSeason]
  )
  const meta = seasonMeta(tab)

  return (
    <div>
      <SeasonsSelector
        series={series}
        selectedSeason={selectedSeason}
        onSeasonChange={selectSeason}
      />
      {meta ? <p className={META_LINE}>{meta}</p> : null}
      <div
        role="tabpanel"
        id={EPISODES_PANEL_ID}
        aria-labelledby={seasonTabId(selectedSeason)}
        className={EPISODES_PANEL}
      >
        <Episodes
          episodes={episodes}
          episodeCount={tab?.episodeCount}
          selectedSeason={selectedSeason}
          isEpisodesLoading={isEpisodesLoading}
          isSeasonStale={isSeasonStale}
          isEpisodesError={isEpisodesError}
          onRetry={retryEpisodes}
          backdrop_path={series?.backdrop_path}
          poster_path={series?.poster_path}
          series_name={series?.name}
          resume={resume}
        />
      </div>
    </div>
  )
}
