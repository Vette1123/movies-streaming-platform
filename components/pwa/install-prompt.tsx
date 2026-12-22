'use client'

import React from 'react'
import { usePathname } from 'next/navigation'
import { ChevronDown, Download, Share, X } from 'lucide-react'

import { trackFeatureUsed } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import { useMounted } from '@/hooks/use-mounted'
import { usePwaInstall } from '@/hooks/use-pwa-install'

const DISMISS_KEY = 'reely-pwa-install-dismissed'
const STEPS_ID = 'pwa-install-steps'

/** Routes that own the whole viewport. A floating bar over a full-bleed reel
 * is not "unobtrusive" - it sits on the video, and in focus mode it is the
 * only thing on screen that is not the film. On /support it covered the prices
 * at phone width (2026-12-22). */
const QUIET_ROUTES = ['/reels', '/support']

// Reads through a guard: localStorage throws in private mode / when storage is
// blocked, and a nudge is never worth taking the page down over.
const wasDismissed = () => {
  try {
    return Boolean(window.localStorage.getItem(DISMISS_KEY))
  } catch {
    return true
  }
}

/**
 * Lightweight, one-time, dismissible install nudge. On Android/Chrome it fires
 * the deferred `beforeinstallprompt`; on iOS (which has no such event) it shows
 * the Share → Add to Home Screen hint. Never shows once installed or after the
 * user dismisses it (remembered in localStorage). Deliberately unobtrusive — a
 * single bottom bar, no nagging. The install action itself lives in the shared
 * `usePwaInstall` hook, so the sidebar / command menu can install even after
 * this nudge is dismissed.
 */
export function InstallPrompt() {
  const { canPrompt, needsIosHint, promptInstall } = usePwaInstall()
  const [dismissedNow, setDismissedNow] = React.useState(false)
  const [stepsOpen, setStepsOpen] = React.useState(false)
  // localStorage is client-only, so the stored flag can't be read during the
  // server render. Gating on mount keeps the server HTML and the first client
  // render identical (both render nothing) without syncing storage into state
  // through an effect, which cost an extra render pass on every page.
  const isMounted = useMounted()
  const pathname = usePathname()

  const remember = React.useCallback(() => {
    setDismissedNow(true)
    try {
      window.localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      // storage blocked — the nudge still hides for this session
    }
  }, [])

  const install = React.useCallback(async () => {
    await promptInstall()
    remember()
  }, [promptInstall, remember])

  // iOS gives a page no way to install itself, so there the card opens the
  // steps instead. It used to ignore taps, and people kept tapping it.
  const toggleSteps = React.useCallback(() => {
    if (!stepsOpen) {
      trackFeatureUsed({ feature: 'pwa_nudge', action: 'steps_opened' })
    }
    setStepsOpen(!stepsOpen)
  }, [stepsOpen])

  if (!isMounted) return null
  if (QUIET_ROUTES.some((route) => pathname?.startsWith(route))) return null
  if (dismissedNow || wasDismissed()) return null
  if (!canPrompt && !needsIosHint) return null

  return (
    <div className="pwa-install-prompt fixed inset-x-3 bottom-3 z-70 mx-auto flex max-h-[calc(100dvh-1.5rem)] max-w-md flex-wrap items-center gap-3 overflow-y-auto rounded-2xl border border-white/15 bg-[rgba(10,12,20,0.82)] px-4 py-3 shadow-[0_10px_40px_rgba(0,0,0,0.55)] backdrop-blur-md backdrop-saturate-150 duration-500 animate-in fade-in slide-in-from-bottom-4 max-[14rem]:gap-2 max-[14rem]:px-3 max-[14rem]:py-2 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
      {/* Under 14rem (a 320px phone at 200% zoom or double text size) the card
          drops the tile and the second line, or it fills most of the screen. */}
      {/* The whole card installs, not just the 60px button on the right.
          PostHog logged four dead clicks on this card in a fortnight and not
          one of them was on a control: two on the card itself, one on the cyan
          tile, one on the download glyph inside it. That tile is a 40px filled
          gradient square with an icon in it — every other filled gradient on
          the site is a button, so it reads as the button, and it did nothing.

          A stretched button rather than a handler on the wrapper: this has to
          be reachable by keyboard and announce itself, and a div with an
          onClick is neither.

          The layering is the whole trick and it only works one way round. The
          tile and the copy are left UNPOSITIONED, so this positioned overlay
          paints over them and takes their clicks. The two real controls carry
          `relative z-10`, which beats a positioned sibling at `z-index: auto`
          whatever the DOM order, so Install and Dismiss keep their own hit
          areas. Putting the overlay behind instead reads as tidier and does
          nothing at all: a click on the tile would hit the tile, bubble to the
          card, and never reach a button that is its sibling rather than its
          ancestor.

          On iOS the same button opens the steps: only Safari's own Share menu
          can install, but a tap still has to answer. */}
      <button
        type="button"
        onClick={needsIosHint ? toggleSteps : install}
        aria-label={needsIosHint ? 'How to install Reely' : 'Install Reely'}
        aria-expanded={needsIosHint ? stepsOpen : undefined}
        aria-controls={needsIosHint && stepsOpen ? STEPS_ID : undefined}
        className="absolute inset-0 rounded-2xl focus-visible:ring-2 focus-visible:ring-cyan-300 focus-visible:outline-hidden focus-visible:ring-inset"
      />
      {/* On the iOS hint the tile is a picture of Safari's Share button. */}
      <div
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-xl max-[14rem]:hidden',
          needsIosHint
            ? 'border border-white/15 bg-white/5 text-white/80'
            : 'bg-linear-to-br from-cyan-300 to-cyan-500 text-[#04121a]'
        )}
      >
        {needsIosHint ? (
          <Share className="size-5" strokeWidth={2} aria-hidden />
        ) : (
          <Download className="size-5" strokeWidth={2.5} aria-hidden />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-white">Install Reely</p>
        <p className="text-xs text-white/70 max-[14rem]:hidden">
          {needsIosHint
            ? 'Add it from your browser in two steps.'
            : 'Full-screen, fast, right on your home screen.'}
        </p>
      </div>
      {needsIosHint && (
        <ChevronDown
          className={cn(
            'size-4 shrink-0 text-white/60 transition-transform duration-150 ease-out',
            !stepsOpen && 'rotate-180'
          )}
          aria-hidden
        />
      )}
      {!needsIosHint && (
        <button
          type="button"
          onClick={install}
          className="relative z-10 shrink-0 rounded-lg bg-linear-to-br from-cyan-300 to-cyan-500 px-3 py-1.5 text-sm font-semibold text-[#04121a] transition hover:brightness-105 active:scale-95 max-[14rem]:order-last max-[14rem]:basis-full"
        >
          Install
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          trackFeatureUsed({ feature: 'pwa_nudge', action: 'dismissed' })
          remember()
        }}
        aria-label="Dismiss"
        className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
      >
        <X className="size-4" aria-hidden />
      </button>
      {needsIosHint && stepsOpen && (
        <ol
          id={STEPS_ID}
          className="relative z-10 basis-full list-decimal space-y-1 border-t border-white/10 pt-2 pl-5 text-sm text-white/80 marker:text-white/60"
        >
          <li>Tap Share in your browser. It may be inside the ••• menu.</li>
          <li>Scroll down and tap “Add to Home Screen”.</li>
        </ol>
      )}
    </div>
  )
}
