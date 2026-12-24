'use client'

import { Check, RefreshCw, TriangleAlert } from 'lucide-react'

import { trackFeatureUsed } from '@/lib/analytics'
import { SYNCED_STORES, type SyncStatus } from '@/lib/library-sync'
import { useAccount } from '@/hooks/use-account'
import { useLibrarySync } from '@/hooks/use-library-sync'
import { useLocalStorage } from '@/hooks/use-local-storage'
import { Button } from '@/components/ui/button'

import { LibrarySearch } from './library-search'
import { SupporterGate } from './supporter-gate'

/**
 * The library section: what is synced, and whether it is.
 *
 * The counts come from localStorage, not from the server, and that is the point
 * being made visually as well as technically — the library is on the device, and
 * sync is a copy of it kept somewhere safe.
 */
export function LibraryPanel() {
  const { pro } = useAccount()
  const { status, syncNow } = useLibrarySync()

  const [watchlist] = useLocalStorage('watchlist', [])
  const [history] = useLocalStorage('watchedItems', [])
  const [completed] = useLocalStorage('completedItems', [])
  const [reviews] = useLocalStorage('reviews', [])
  const [hidden] = useLocalStorage('hiddenItems', [])

  // Typed by the store list, so a store added there without a count here is a
  // compile error. "Titles you hid" said 0 for everybody until it was.
  const counts: Record<(typeof SYNCED_STORES)[number]['key'], number> = {
    watchlist: watchlist.length,
    watchedItems: history.length,
    completedItems: completed.length,
    reviews: reviews.length,
    hiddenItems: hidden.length,
  }

  if (!pro) {
    return (
      <SupporterGate title="Your library, on every device">
        Right now your saved titles, watch history and ticked-off episodes live
        in this browser and nowhere else. A new phone starts from nothing.
        Supporting Reely keeps all three in step across everything you sign in
        on, and puts them somewhere a cleared browser cannot take them.
      </SupporterGate>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {SYNCED_STORES.map(({ key, label }) => (
          <div key={key} className="rounded-lg border bg-card/50 p-4">
            <p className="font-mono text-2xl font-semibold tabular-nums">
              {counts[key].toLocaleString('en-US')}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SyncNote status={status} />
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            trackFeatureUsed({ feature: 'library_sync', action: 'sync_now' })
            void syncNow()
          }}
          disabled={status === 'syncing'}
        >
          <RefreshCw
            className={`mr-2 size-4 ${status === 'syncing' ? 'animate-spin' : ''}`}
            aria-hidden
          />
          Sync now
        </Button>
      </div>

      <p className="max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
        Changes sync a couple of seconds after you make them, and whenever you
        leave the tab. Nothing is recorded about what you watch beyond the
        titles you save and tick off yourself, and deleting your account takes
        all of it with you.
      </p>

      <LibrarySearch />
    </div>
  )
}

function SyncNote({ status }: { status: SyncStatus }) {
  if (status === 'syncing') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <RefreshCw className="size-4 animate-spin" aria-hidden /> Syncing
      </p>
    )
  }
  if (status === 'error') {
    return (
      <p className="flex max-w-[60ch] items-start gap-2 text-sm text-muted-foreground">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        Could not reach the server. Your library is safe on this device and will
        sync when it is back.
      </p>
    )
  }
  if (status === 'full') {
    return (
      <p className="flex max-w-[60ch] items-start gap-2 text-sm text-muted-foreground">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        This browser has no room left for Reely, so part of your library is not
        on this device. Your account still has all of it. Clear some site data,
        then sync again.
      </p>
    )
  }
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Check className="size-4" aria-hidden /> Up to date
    </p>
  )
}
