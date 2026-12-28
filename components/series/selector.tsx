'use client'

import * as React from 'react'

import { SeriesDetails } from '@/types/series-details'
import { trackSeasonSelected } from '@/lib/analytics'
import { seasonTabsOf, stepTab } from '@/lib/season-tabs'
import { cn } from '@/lib/utils'
import { NewBadgeWhenRecent } from '@/components/new-badge-when-recent'

// The end padding is as wide as the fade, so the last tab scrolls clear of it.
const TAB_ROW =
  'no-scrollbar relative -mx-5 flex snap-x scroll-px-5 gap-2 overflow-x-auto mask-[linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)] pr-10 pb-1 pl-5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:mask-none sm:px-0'
export const TAB_PILL =
  'flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap'

// 67 seasons wrapped into seven rows and pushed the first episode 310px down a
// laptop screen. Past this many, the wall is three and a half rows that scroll,
// under the same fade turned downwards. The scroll padding keeps a tab reached
// with the arrow keys clear of that fade.
const WALL_OF_TABS = 24
const TAB_WALL =
  'sm:-m-1 sm:max-h-46 sm:overflow-y-auto sm:mask-[linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)] sm:scroll-pt-1 sm:scroll-pb-7 sm:p-1 sm:pb-6'

/** Shared with the loading state in season-navigator.tsx. */
export const tabRow = (tabs: number) =>
  cn(TAB_ROW, tabs > WALL_OF_TABS && TAB_WALL)

export const EPISODES_PANEL_ID = 'episodes-panel'
export const seasonTabId = (season: string | number) => `season-tab-${season}`

interface SeasonsSelectorProps {
  series: SeriesDetails
  selectedSeason: string
  onSeasonChange: (season: string) => void
}

/**
 * Every season, in one row of tabs.
 *
 * This was a Radix <Select>: one 44px box reading "Season 1" in the corner of a
 * 288px column, so how many seasons a show had, and that there was anything
 * to pick at all, was one click away. A row shows them all. On a phone it
 * scrolls sideways under a fade, and the selected tab is brought into view.
 *
 * Manual activation (arrows move focus, Enter/Space or a click selects), not
 * automatic: every selection is a season fetch, and arrowing across a long
 * show would fire one per tab passed over.
 *
 * Controlled, not uncontrolled: continue-watching can move the selection to the
 * resumed season after mount.
 */
export function SeasonsSelector({
  series,
  selectedSeason,
  onSeasonChange,
}: SeasonsSelectorProps) {
  const tabs = React.useMemo(() => seasonTabsOf(series?.seasons), [series])
  const listRef = React.useRef<HTMLDivElement>(null)
  const tabRefs = React.useRef<(HTMLButtonElement | null)[]>([])

  const select = (season: number) => {
    if (String(season) === selectedSeason) return
    trackSeasonSelected({ media_id: series?.id, season })
    onSeasonChange(String(season))
  }

  // Bring the selected tab into view inside the row — by scrolling the ROW.
  // scrollIntoView would scroll the page as well, pulling the visitor down to
  // the episodes the moment a resumed season was picked for them.
  React.useEffect(() => {
    const list = listRef.current
    const index = tabs.findIndex((tab) => String(tab.season) === selectedSeason)
    const tab = tabRefs.current[index]
    if (!list || !tab) return
    const target = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2
    list.scrollLeft = Math.max(0, target)
    list.scrollTop = Math.max(
      0,
      tab.offsetTop - (list.clientHeight - tab.offsetHeight) / 2
    )
  }, [selectedSeason, tabs])

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const next = stepTab(index, event.key, tabs.length)
    if (next === null) return
    event.preventDefault()
    tabRefs.current[next]?.focus()
  }

  if (!tabs.length) return null

  return (
    // The fade tells a phone there is more to the right; it is a mask, so it
    // fades whatever is under it rather than painting a colour that has to
    // match the page.
    <div
      ref={listRef}
      role="tablist"
      aria-label="Seasons"
      className={tabRow(tabs.length)}
    >
      {tabs.map((tab, index) => {
        const selected = String(tab.season) === selectedSeason
        return (
          <button
            key={tab.season}
            ref={(node) => {
              tabRefs.current[index] = node
            }}
            type="button"
            role="tab"
            id={seasonTabId(tab.season)}
            aria-selected={selected}
            aria-controls={EPISODES_PANEL_ID}
            tabIndex={selected ? 0 : -1}
            onClick={() => select(tab.season)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              TAB_PILL,
              'relative snap-start scroll-mt-20 transition-[color,background-color,scale] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden active:scale-[0.97] motion-reduce:transition-none',
              selected
                ? 'bg-foreground text-background'
                : 'bg-white/6 text-muted-foreground ring-1 ring-white/10 ring-inset hover:bg-white/10 hover:text-foreground'
            )}
          >
            {tab.label}
            <NewBadgeWhenRecent
              date={tab.airDate}
              label="New"
              className="static -my-1 px-1.5 py-0 text-[10px]"
            />
          </button>
        )
      })}
    </div>
  )
}
