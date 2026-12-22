import { afterNextPaint } from '@/lib/after-paint'

/**
 * A sheet's `onOpenAutoFocus`: move focus one frame after the tap instead of
 * inside it, to its first button (Radix skips links too). Focusing makes the
 * browser style the new panel at once, on top of the pass its own frame does
 * anyway: 38ms of the menu tap on a slowed phone CPU.
 */
export function focusSheetAfterPaint(event: {
  preventDefault: () => void
  currentTarget: EventTarget | null
}): void {
  event.preventDefault()
  // Both read now: the browser clears currentTarget after the event, and the
  // sheet's body fills in later, which would put its own buttons before Close.
  const panel = event.currentTarget as HTMLElement | null
  const first = panel?.querySelector<HTMLElement>('button:not([disabled])')
  afterNextPaint(() => {
    if (panel?.contains(document.activeElement)) return
    first?.focus({ preventScroll: true })
  })
}

/**
 * `onCloseAutoFocus` for a dialog opened by plain state instead of a Radix
 * trigger. Radix hands focus back to its trigger only, so without one a
 * keyboard was dropped at the top of the page.
 */
export function returnFocusTo(
  opener: HTMLElement | null,
  event: { preventDefault: () => void }
): void {
  event.preventDefault()
  opener?.focus({ preventScroll: true })
}
