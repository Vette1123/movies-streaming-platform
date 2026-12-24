'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

/**
 * A section that could not be read, said in words and with a way out.
 *
 * Never swap this for the section's empty state: "No lists yet" after a failed
 * request tells somebody their work is gone.
 *
 * It stays on screen while the retry runs, rather than giving way to a
 * skeleton: a second failure then moves nothing, and the button keeps the
 * keyboard's focus. `aria-disabled` for the same reason, since `disabled` drops it.
 */
export function LoadFailed({
  onRetry,
  children,
}: {
  onRetry: () => Promise<unknown>
  children: React.ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [retried, setRetried] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // A retry that works removes this box and the focused button in it. The
  // section's heading takes the focus, not the top of the page.
  useLayoutEffect(() => {
    const node = box.current
    return () => {
      if (!node?.contains(document.activeElement)) return
      node.closest('section')?.querySelector('h2')?.focus()
    }
  }, [])

  const retry = async () => {
    if (busy) return
    setBusy(true)
    await onRetry()
    setBusy(false)
    setRetried(true)
  }

  return (
    <div
      ref={box}
      role="alert"
      className="max-w-[60ch] space-y-4 rounded-lg border border-dashed p-5"
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        {children}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-disabled={busy}
        className="aria-disabled:opacity-60"
        onClick={() => void retry()}
      >
        <RefreshCw
          className={cn('mr-2 size-4', busy && 'animate-spin')}
          aria-hidden
        />
        {busy ? 'Trying…' : 'Try again'}
      </Button>
      {retried && !busy && (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Still not loading. Wait a minute, then try again.
        </p>
      )}
    </div>
  )
}
