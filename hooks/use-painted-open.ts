import * as React from 'react'

import { afterNextPaint } from '@/lib/after-paint'

// True once an open dialog has painted its first frame. It stays true while the
// dialog closes, so the body leaves with its panel instead of blanking first,
// and starts over at the next open.
//
// Search and the mobile menu built their whole body (cmdk items, companion
// apps, drawer sections) inside the tap that opened them, so phones painted
// that tap 400-800ms later (PostHog INP by target, Nov 2026). The shell and
// any input still mount in the tap: iOS only raises the keyboard for a focus
// made inside the gesture. The body waits for this flag, one frame later,
// under the open animation.
export function usePaintedOpen(open: boolean): boolean {
  const [painted, setPainted] = React.useState(false)
  const [wasOpen, setWasOpen] = React.useState(open)

  // Reset during render, so the frame that opens is already the empty one.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setPainted(false)
  }

  React.useEffect(() => {
    if (!open) return
    return afterNextPaint(() => setPainted(true))
  }, [open])

  return painted
}
