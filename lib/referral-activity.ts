'use client'

import { cachedProfile, hasAccountHint } from '@/lib/account'

const STORAGE_PREFIX = 'reely_referral_activity'

let inFlight = false

function storageKey(): string {
  const email = cachedProfile()?.email
  return email ? `${STORAGE_PREFIX}:${email}` : STORAGE_PREFIX
}

function alreadyReported(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function markReported(key: string): void {
  try {
    window.localStorage.setItem(key, '1')
  } catch {
    // Private mode or a full quota: the next play or save tries once more.
  }
}

/**
 * Tell the Worker this signed-in account has actually used Reely, so a
 * referral it arrived through can count (see activateReferral in
 * lib/billing/gifts.ts).
 *
 * Free accounts keep their library in localStorage and never reach /api/sync,
 * so the browser has to be the one to report a first play or save. This is
 * fire-and-forget and once per account/browser: the server is idempotent, but
 * there is no reason to put a request behind every click. Only a browser with
 * the account hint cookie asks, because a signed-out visitor has no referral.
 */
export function noteReferralActivity(): void {
  if (typeof window === 'undefined') return
  if (!hasAccountHint()) return
  const key = storageKey()
  if (alreadyReported(key) || inFlight) return
  inFlight = true
  void (async () => {
    try {
      const response = await fetch('/api/gifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'activate' }),
        keepalive: true,
      })
      if (response.ok) markReported(key)
    } catch {
      // Best effort: the next play or save tries again.
    } finally {
      inFlight = false
    }
  })()
}
