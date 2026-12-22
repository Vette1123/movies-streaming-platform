import { useLayoutEffect } from 'react'

/**
 * Keeps the site footer and the sponsor card off the page while a list still
 * has more to load (the rule is `body[data-list-has-more]` in globals.css).
 *
 * They sit right under the list and together are taller than most screens, so
 * every page that lands shoves them away under the reader, and a fling to the
 * bottom always shows them in the gap between pages. No amount of skeleton
 * fixes that: scroll-max follows the document. They return at the end, and when
 * a page fails, so a blocked connection never costs anyone the footer.
 *
 * A layout effect, so they leave in the same frame the list grows in. One frame
 * later is a layout shift.
 */
export function useHoldFooter(hold: boolean) {
  useLayoutEffect(() => {
    if (!hold) return
    document.body.dataset.listHasMore = 'true'
    return () => {
      delete document.body.dataset.listHasMore
    }
  }, [hold])
}
