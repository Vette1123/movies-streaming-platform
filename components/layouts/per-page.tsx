'use client'

import { Fragment, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'

/**
 * Gives every page its own copy of a block the root layout shares.
 *
 * The footer sits right under the page, so React kept one node for all of them
 * and the browser saw it jump from one page's end to the next one's. That is a
 * layout shift with nobody watching anything move: 0.27 on Back to the phone
 * homepage (2026-12-22). A new node has no old place to have moved from.
 */
export function PerPage({ children }: { children: ReactNode }) {
  return <Fragment key={usePathname()}>{children}</Fragment>
}
