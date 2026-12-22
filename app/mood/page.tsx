'use client'

import * as React from 'react'
import Link from 'next/link'

import { trackFeatureUsed } from '@/lib/analytics'
import { Mood, moodById, MOODS, moodToFilters } from '@/lib/moods'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { DiscoverGrid } from '@/components/media/discover-grid'

// The mood picker compiles a feeling down to the same discover call the genre
// pages make, so it renders through the same grid — see DiscoverGrid.

type MoodMedia = 'movie' | 'tv'

// Memoised: the pick below re-renders the page once for the card and once for the
// results, and the first pass must not touch the grid.
const MoodResults = React.memo(function MoodResults({
  mood,
  mediaType,
}: {
  mood: Mood
  mediaType: MoodMedia
}) {
  return (
    <DiscoverGrid
      mediaType={mediaType}
      filters={moodToFilters(mood, mediaType)}
      cacheKey={['mood', mood.id, mediaType]}
      emptyMessage="Nothing matched this mood — try another."
    />
  )
})

const MEDIA_TABS: { id: MoodMedia; label: string }[] = [
  { id: 'movie', label: 'Films' },
  { id: 'tv', label: 'Series' },
]

export default function MoodPage() {
  const [activeId, setActiveId] = React.useState<string | null>(null)
  const [mediaType, setMediaType] = React.useState<MoodMedia>('movie')
  // The card and the tab light up in the tap; the grid follows after that paint.
  const mood = moodById(React.useDeferredValue(activeId))
  const resultsType = React.useDeferredValue(mediaType)
  const resultsRef = React.useRef<HTMLDivElement>(null)

  // The pick lives in the URL, so "scare me, series" is a link you can send and
  // a reload you can survive. Written with history.replaceState and read from
  // window.location on mount rather than through nuqs: a useSearchParams read
  // bails the whole route to client-side rendering under `output: 'export'`,
  // and this page's heading is the only thing a crawler gets.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = params.get('mood')
    // After mount on purpose: the prerendered HTML knows no query string, so
    // reading it during render would hydrate into markup the server never
    // produced.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (moodById(fromUrl)) setActiveId(fromUrl)
    if (params.get('type') === 'tv') setMediaType('tv')
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [])

  const syncUrl = (id: string | null, type: MoodMedia) => {
    const params = new URLSearchParams()
    if (id) params.set('mood', id)
    if (id && type === 'tv') params.set('type', 'tv')
    const query = params.toString()
    window.history.replaceState(
      null,
      '',
      query ? `${window.location.pathname}?${query}` : window.location.pathname
    )
  }

  // On a phone the eight mood cards fill the screen, so a pick used to change
  // something entirely below the fold and read as "nothing happened".
  const pick = (id: string) => {
    const next = id === activeId ? null : id
    setActiveId(next)
    syncUrl(next, mediaType)
    if (next) {
      trackFeatureUsed({
        feature: 'mood',
        action: 'picked',
        mood: next,
        media_type: mediaType,
      })
      window.setTimeout(
        () => resultsRef.current?.scrollIntoView({ behavior: 'smooth' }),
        60
      )
    }
  }

  const selectMedia = (type: MoodMedia) => {
    setMediaType(type)
    syncUrl(activeId, type)
    trackFeatureUsed({
      feature: 'mood',
      action: 'media_switched',
      media_type: type,
    })
  }

  return (
    <section className="container min-h-svh py-20 lg:py-32">
      <h1 className="text-2xl font-bold lg:text-3xl">
        What are you in the mood for?
      </h1>
      <p className="mt-2 max-w-xl text-sm text-muted-foreground">
        Skip the scrolling. Pick the feeling, get a stack tuned for it. Every
        pick is rated 6.5+ by people who watched it.
      </p>

      <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {MOODS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            data-testid={`mood-${entry.id}`}
            onClick={() => pick(entry.id)}
            aria-pressed={entry.id === activeId}
            className={cn(
              // flex-col, because a <button> vertically CENTRES its content
              // when the grid stretches it taller than that content - which is
              // why the titles in one row did not line up with each other.
              'flex flex-col items-start rounded-xl border p-4 text-left transition',
              entry.id === activeId
                ? 'border-primary bg-primary/10'
                : 'hover:border-foreground/30'
            )}
          >
            <span className="text-2xl">{entry.emoji}</span>
            <span className="mt-1 block font-semibold">{entry.label}</span>
            <span className="block text-xs text-muted-foreground">
              {entry.blurb}
            </span>
          </button>
        ))}
      </div>

      <div ref={resultsRef} className="mt-10 scroll-mt-24">
        {mood ? (
          <>
            {/* A mood is a feeling, not a format — "make me laugh" is as much a
                sitcom as a comedy film. The genre ids differ per type, which is
                why the mood carries both sets. */}
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              {/* The stack had no heading at all: the page outline stopped at
                  the h1 and both a crawler and a screen reader met a wall of
                  posters with nothing naming them. Visible rather than
                  sr-only, because on a phone the picker scrolls off and this
                  is then the only thing saying which mood is showing. */}
              <h2 className="text-lg font-semibold">{mood.label}</h2>
              <div className="inline-flex rounded-full border p-1">
                {MEDIA_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`mood-media-${tab.id}`}
                    onClick={() => selectMedia(tab.id)}
                    aria-pressed={mediaType === tab.id}
                    className={cn(
                      'rounded-full px-4 py-1.5 text-sm font-medium transition',
                      mediaType === tab.id
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            <MoodResults mood={mood} mediaType={resultsType} />
          </>
        ) : (
          <div className="rounded-xl border border-dashed border-border/60 p-10 text-center text-sm text-muted-foreground">
            Tap a mood above and the stack appears here.
            <div className="mt-4">
              <Link href="/reels" className={buttonVariants({ size: 'sm' })}>
                Or swipe trailers in Reels
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
