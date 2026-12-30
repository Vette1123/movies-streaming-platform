'use client'

import * as React from 'react'
import dynamic from 'next/dynamic'
import { Search } from 'lucide-react'

import { Button } from '@/components/ui/button'

// The command palette (cmdk + avatar + debounce + the search server-action, ~645
// lines) sits in the root layout, so it used to ship in the first-load JS of
// every page even though it's closed until the user hits ⌘K or the search box.
// Load it on the client only, as its own chunk.
const CommandMenu = dynamic(
  () => import('@/components/command-menu').then((m) => m.CommandMenu),
  { ssr: false }
)

/**
 * The header's search button, and the palette it opens.
 *
 * The button is NOT in the palette's chunk. It was, with a grey box in its place
 * until the chunk landed, and a tap on that box did nothing. Until the palette
 * fills `openRef`, lib/early-search.ts keeps the tap and lights the border.
 */
export function HeaderSearch() {
  const openerRef = React.useRef<HTMLButtonElement>(null)
  const openRef = React.useRef<(() => void) | null>(null)

  return (
    <>
      <Button
        ref={openerRef}
        data-search-button
        variant="outline"
        aria-haspopup="dialog"
        // Widens only where there is room to spare. It used to jump to 16rem
        // at lg, which is exactly the band where the desktop nav is fighting
        // for the same pixels. Under 340px the label does not fit whole (it
        // read "Sear..." at 320), so there it is the icon alone, centred.
        className="relative w-full justify-start pl-9 text-sm text-muted-foreground transition-colors hover:border-primary/40 in-data-search-waiting:border-primary! max-[21.25rem]:px-0 sm:pr-14 md:w-44 min-[85rem]:w-52 2xl:w-64"
        onClick={() => openRef.current?.()}
      >
        <Search
          className="absolute left-3 size-4 shrink-0 opacity-60 max-[21.25rem]:left-1/2 max-[21.25rem]:-translate-x-1/2"
          aria-hidden
        />
        <span className="truncate max-[21.25rem]:sr-only">Search...</span>
        <kbd className="pointer-events-none absolute top-1/2 right-2 hidden h-6 -translate-y-1/2 items-center gap-1 rounded-md border bg-background px-1.5 font-mono text-[11px] font-medium text-muted-foreground shadow-sm select-none sm:flex">
          <span className="text-sm leading-none">⌘</span>K
        </kbd>
      </Button>
      <CommandMenu openerRef={openerRef} openRef={openRef} />
    </>
  )
}
