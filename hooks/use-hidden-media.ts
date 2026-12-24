import { useCallback, useMemo } from 'react'

import { trackNotInterested, trackNotInterestedUndone } from '@/lib/analytics'
import {
  buildWatchedItem,
  titleKey,
  useLocalStorage,
  WatchedItem,
  WatchedSource,
} from '@/hooks/use-local-storage'

/**
 * "Not interested" — titles to keep out of recommendations and rails.
 *
 * Its own localStorage key, and its own sync store, for the same reason the
 * watchlist is separate from the watch history: hiding something is a statement
 * about what you want to be shown, not about what you have seen, and folding it
 * into either one would corrupt the stats built on them.
 *
 * The server side is nearly free. `hidden` is in SYNC_STORES, so it rides the
 * ordinary per-title sync and follows a supporter between devices with no new
 * endpoint — and lib/foryou/routes.ts excludes it without a line of change,
 * because its exclusion set is built from EVERY key in EVERY store.
 *
 * The full item is stored rather than a bare id, so the account page can show
 * what you hid, with its artwork, and let you undo it. A list of numbers would
 * be a list nobody could read.
 */
const HIDDEN_KEY = 'hiddenItems'

interface HiddenMediaHookResult {
  hidden: WatchedItem[]
  /** `titleKey` of each, for the O(1) test every card on a page makes. */
  hiddenKeys: Set<string>
  hide: (media: WatchedSource) => void
  unhide: (item: WatchedItem) => void
  clear: () => void
}

export function useHiddenMedia(): HiddenMediaHookResult {
  const [hidden, setHidden] = useLocalStorage(HIDDEN_KEY, [])

  // A Set, memoised on the array reference, because the caller is a grid: a
  // hundred cards each running `.some()` over a few hundred hidden titles is
  // the kind of quadratic scan that only shows up on the devices least able to
  // absorb it.
  const hiddenKeys = useMemo(() => new Set(hidden.map(titleKey)), [hidden])

  const hide = useCallback(
    (media: WatchedSource) => {
      // One builder for every store, so a hidden title carries the same shape
      // (and the same key) as a watchlisted one. See WatchedSource: it is the
      // structural minimum precisely so a grid tile can be hidden without a
      // cast or a second nearly-identical builder.
      const item = buildWatchedItem(media)
      if (hiddenKeys.has(titleKey(item))) return
      setHidden([...hidden, item])
      trackNotInterested({
        media_id: item.id,
        media_type: item.type === 'movie' ? 'movie' : 'tv',
        title: item.title,
      })
    },
    [hidden, hiddenKeys, setHidden]
  )

  const unhide = useCallback(
    (item: WatchedItem) => {
      const key = titleKey(item)
      setHidden(hidden.filter((entry) => titleKey(entry) !== key))
      trackNotInterestedUndone({
        media_id: item.id,
        media_type: item.type === 'movie' ? 'movie' : 'tv',
        title: item.title,
      })
    },
    [hidden, setHidden]
  )

  const clear = useCallback(() => setHidden([]), [setHidden])

  return { hidden, hiddenKeys, hide, unhide, clear }
}
