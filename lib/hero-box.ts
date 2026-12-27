import type { CSSProperties } from 'react'

const SCREEN = '100svh'

/**
 * The detail hero's box. It is one screen tall, and until play it may grow past
 * that: its copy hangs from the bottom, so in a box that could not grow whatever
 * did not fit left through the TOP, where nothing scrolls. A phone on its side
 * lost the title that way, and 200% text lost the title and the synopsis.
 *
 * While something plays the box is exactly one screen again, which is what the
 * player's percentage sizes measure, and the copy is out of flow so its exit
 * animation cannot push the frame around. Inline, so no CSS build can drop it.
 */
export function heroBox(playing: boolean): {
  section: CSSProperties
  copy: CSSProperties
  copyClass: string
} {
  if (playing) {
    return {
      section: { height: SCREEN },
      copy: {},
      // Out of flow it spans the container's padding box, so it repeats the
      // container's own gutter (the container utility in styles/globals.css).
      copyClass: 'absolute inset-0 px-5 sm:px-8',
    }
  }
  return {
    section: { minHeight: SCREEN },
    copy: { minHeight: SCREEN },
    copyClass: 'relative w-full min-w-0',
  }
}
