'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  accountSnapshot,
  cachedProfile,
  type AccountState,
} from '@/lib/account'
import { trackApiError } from '@/lib/analytics'
import { subscribeSyncSettled } from '@/lib/library-sync'
import type { NextUpItem } from '@/lib/nextup/routes'
import { PLAYBACK_STORAGE_KEY } from '@/lib/playback-positions'
import { useAccount } from '@/hooks/use-account'
import { subscribeStore } from '@/hooks/use-local-storage'

export type NextUpState = 'loading' | 'ready' | 'failed'

/**
 * How long a local library edit waits before the queue re-reads the server.
 *
 * Slightly longer than the sync engine's own debounce, so the common path is:
 * tick an episode → sync lands (~2s) → settled signal fires → one refetch that
 * already sees the new rows. This timer is the fallback for paths without a
 * settled signal — another tab's edits arriving over a storage event.
 */
const STORE_REFRESH_DELAY_MS = 2500

/** A beat after "sync landed", so the response that just wrote is readable. */
const SETTLE_DELAY_MS = 300

/**
 * Returning attention re-reads the queue only if it is at least this stale.
 *
 * Tab-switching should never cost a request per switch; the sync-settled path
 * already covers same-device changes, so this exists for "I watched something
 * on my phone ten minutes ago and just came back".
 */
const VISIBLE_THROTTLE_MS = 15_000

interface NextUpAnswer {
  items: NextUpItem[]
  started: number
}

interface NextUpQueue {
  key: string
  state: NextUpState
  items: NextUpItem[]
  started: number
}

/**
 * The last answer per account this visit, so a remount paints the row at once.
 *
 * Every return to the homepage (Back, the logo) mounts the row afresh. Starting
 * from an empty queue meant no row until /api/next-up answered — 200ms to 2s on
 * a cold Worker — and then the row shoved the restored scroll position down.
 * The remount now shows what it showed a moment ago and refreshes in place.
 *
 * Keyed by the signed-in account's email, because a shared browser can sign in
 * as somebody else without a full page load (the account store updates in
 * place); a single slot handed the first person's queue to the second. Bounded
 * so switching accounts cannot grow this module forever.
 *
 * Module memory, not localStorage: it never exists during hydration (so the
 * server HTML still matches), and it dies with the tab. An answer saying "not
 * entitled" (401/402) clears the slot it belongs to.
 */
const answers = new Map<string, NextUpAnswer>()

export const MAX_CACHED_NEXT_UP_ACCOUNTS = 4

/**
 * Whose queue this is. Email is the one field the account store and the cached
 * profile agree on before the first refresh answers; signed-out and not-yet-
 * answered are kept apart so a sign-out never paints the anonymous queue.
 */
function accountKeyOf(account: AccountState): string {
  const email = account.email ?? cachedProfile()?.email
  if (email) return email
  return account.signedIn === false ? 'signed-out' : 'anonymous'
}

function rememberAnswer(accountKey: string, answer: NextUpAnswer | null): void {
  answers.delete(accountKey)
  if (!answer) return
  answers.set(accountKey, answer)
  while (answers.size > MAX_CACHED_NEXT_UP_ACCOUNTS) {
    answers.delete(answers.keys().next().value as string)
  }
}

/** Record (or with null, forget) the queue the next mount starts from. */
export function rememberNextUp(
  items: NextUpItem[] | null,
  started = items?.length ?? 0,
  accountKey = accountKeyOf(accountSnapshot())
): void {
  rememberAnswer(accountKey, items ? { items, started } : null)
}

/**
 * The up-next queue, kept live.
 *
 * One fetcher shared by the home rail and the account panel, because a queue
 * that only updates on reload is a database view, not a feature. After the
 * first load, every trigger maps to exactly one moment the server's answer
 * could have changed:
 *
 * - **a sync settled** — this device pushed an edit, pulled another device's,
 *   or confirmed there was nothing new. That is the moment to look again.
 * - **a local store changed** — the same data arriving cross-tab through a
 *   storage event, where nobody else's sync will ever notify this tab.
 * - **attention returned** (visible again, or restored from bfcache) — the
 *   cheapest possible "am I current?" check, throttled.
 *
 * No interval, no polling while hidden: requests happen when something happened
 * or when somebody is actually looking.
 */
export function useNextUp(enabled: boolean): {
  state: NextUpState
  items: NextUpItem[]
  started: number
  reload: () => Promise<void>
} {
  const account = useAccount()
  const accountKey = accountKeyOf(account)

  const [queue, setQueue] = useState<NextUpQueue>(() => {
    const answer = answers.get(accountKey)
    return {
      key: accountKey,
      state: answer ? 'ready' : 'loading',
      items: answer?.items ?? [],
      started: answer?.started ?? 0,
    }
  })

  // Adjust during render, the same way BlurredImage recycles its src: when the
  // account store answers as somebody else, this render must not paint the
  // previous account's queue even for a frame.
  if (queue.key !== accountKey) {
    const answer = answers.get(accountKey)
    setQueue({
      key: accountKey,
      state: answer ? 'ready' : 'loading',
      items: answer?.items ?? [],
      started: answer?.started ?? 0,
    })
  }

  const loadingKeysRef = useRef(new Set<string>())
  const lastLoadRef = useRef({ key: '', at: 0 })
  const storeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    const key = accountKey
    if (loadingKeysRef.current.has(key)) return
    loadingKeysRef.current.add(key)
    try {
      const response = await fetch('/api/next-up')
      const body = (await response.json().catch(() => null)) as {
        success?: boolean
        items?: NextUpItem[]
        started?: number
      } | null
      if (!response.ok || !body?.success) {
        if (response.status === 401 || response.status === 402) {
          rememberAnswer(key, null)
        }
        // Functional update keyed on `key`: a response for an account that is
        // no longer signed in here is dropped instead of painting over the new
        // account's queue.
        setQueue((prev) =>
          prev.key === key ? { ...prev, state: 'failed' } : prev
        )
        trackApiError({
          source: 'next_up',
          message: `next-up failed: ${response.status}`,
          status: response.status,
        })
        return
      }
      const nextItems = body.items ?? []
      const nextStarted = body.started ?? 0
      rememberAnswer(key, { items: nextItems, started: nextStarted })
      setQueue((prev) =>
        prev.key === key
          ? {
              key,
              state: 'ready',
              items: nextItems,
              started: nextStarted,
            }
          : prev
      )
      lastLoadRef.current = { key, at: Date.now() }
    } catch {
      setQueue((prev) =>
        prev.key === key ? { ...prev, state: 'failed' } : prev
      )
      trackApiError({
        source: 'next_up',
        message: 'network failure',
        expected: true,
      })
    } finally {
      loadingKeysRef.current.delete(key)
    }
  }, [accountKey])

  useEffect(() => {
    if (!enabled) return

    // Same shape as every panel's first load: a fetch is what an effect is
    // for, and the rule only fires because the failure path settles state
    // synchronously before the first await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load()

    const scheduleWith = (timer: typeof storeTimer, delay: number) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void load(), delay)
    }

    // Two independent fuses, so a failed sync (no settled signal, offline) can
    // never cancel the store-driven retry that would have followed it.
    const offSettled = subscribeSyncSettled((ok) => {
      if (ok) scheduleWith(settleTimer, SETTLE_DELAY_MS)
    })
    const offCompleted = subscribeStore('completedItems', () =>
      scheduleWith(storeTimer, STORE_REFRESH_DELAY_MS)
    )
    const offHistory = subscribeStore('watchedItems', () =>
      scheduleWith(storeTimer, STORE_REFRESH_DELAY_MS)
    )
    const offPositions = subscribeStore(PLAYBACK_STORAGE_KEY, () =>
      scheduleWith(storeTimer, STORE_REFRESH_DELAY_MS)
    )

    const loadedRecently = () =>
      lastLoadRef.current.key === accountKey &&
      Date.now() - lastLoadRef.current.at < VISIBLE_THROTTLE_MS

    // Attention returned. bfcache restores (mobile Back especially) resurrect
    // a frozen page whose data predates wherever the person just was — the one
    // case `persisted` distinguishes from an ordinary load.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (loadedRecently()) return
      void load()
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      if (loadedRecently()) return
      void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pageshow', onPageShow)

    return () => {
      offSettled()
      offCompleted()
      offHistory()
      offPositions()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pageshow', onPageShow)
      for (const timer of [storeTimer, settleTimer]) {
        if (timer.current) clearTimeout(timer.current)
      }
    }
  }, [enabled, accountKey, load])

  // While React re-renders after the account changed, answer from the new
  // account's slot rather than the stale queue object above.
  const view =
    queue.key === accountKey
      ? queue
      : (() => {
          const answer = answers.get(accountKey)
          return {
            key: accountKey,
            state: answer ? ('ready' as const) : ('loading' as const),
            items: answer?.items ?? [],
            started: answer?.started ?? 0,
          }
        })()
  return {
    state: view.state,
    items: view.items,
    started: view.started,
    reload: load,
  }
}
