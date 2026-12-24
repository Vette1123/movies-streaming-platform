/**
 * Where focus goes when the control that had it is removed: the heading of the
 * section it was in, never the top of the page. The page itself stays put.
 */
export const focusSectionHeading = (inside: Element | null): void =>
  inside
    ?.closest('section:has(h2)')
    ?.querySelector('h2')
    ?.focus({ preventScroll: true })
