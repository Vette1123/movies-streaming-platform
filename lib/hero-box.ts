import type { CSSProperties } from 'react'

const SCREEN = '100svh'

/**
 * Copy that hangs from the bottom of its box is pushed up by every line that
 * arrives after it. A browser paints a page while it is still downloading, so a
 * paint between the title and the synopsis showed the title low and then moved
 * it (a layout shift of up to 0.15 on a phone). The copy waits, a few hundred
 * bytes, for the element that closes it. A browser without `:has()` drops the
 * whole rule and shows the copy as it comes.
 */
export const HERO_WHOLE = '[&:not(:has([data-hero-end]))]:invisible'
/** Spread on the last element of the copy. */
export const HERO_END = { 'data-hero-end': '', hidden: true }

/**
 * The detail hero's copy: its column and the type of its two paragraphs. The
 * loading screen of a tail page (app/media-fallback) prints the same words
 * before React runs, so both read them here and nothing moves or changes size
 * when the real hero takes over.
 */
export const HERO_COPY_COLUMN = `${HERO_WHOLE} flex flex-col justify-end pt-20 pb-28 lg:pb-24 [@media(max-height:500px)]:pt-16`
export const HERO_TAGLINE_TEXT =
  'mt-2 w-full text-base text-white/85 italic drop-shadow-sm sm:text-lg [@media(max-height:640px)]:hidden'
export const HERO_FACTS_ROW =
  'my-2 flex flex-wrap items-center gap-2 sm:my-3 lg:my-4 lg:gap-3'
export const HERO_FACTS_DATE = 'text-xs text-white/90 drop-shadow-sm lg:text-sm'
/**
 * One row for five actions and for six (a title with a trailer), from 320px up.
 * The loading screen cannot know which it will be, and a row that wraps for one
 * of them moves the words above it when the real buttons arrive. Six fit in
 * 318px, so the gaps and captions tighten under 358px. From 640px Play shares
 * the row and has to fit "Resume S10 · E12", so it is a slimmer pill until lg
 * and Trailer drops its label until md.
 */
export const HERO_ACTION_ROW =
  'mt-5 flex w-full flex-wrap items-start justify-between gap-x-1.5 gap-y-4 max-[358px]:gap-x-0.5 sm:mt-6 sm:items-center sm:justify-start sm:gap-1.5 md:gap-3'
export const HERO_PLAY = 'w-full sm:w-auto sm:max-lg:px-5 sm:max-lg:text-lg'
export const HERO_TRAILER =
  'sm:max-md:w-11 sm:max-md:gap-0 sm:max-md:px-0 sm:max-md:[&>span]:hidden'
export const HERO_ACTION = 'flex flex-col items-center gap-1.5'
/** A caption under an action's circle on a phone. */
export const HERO_ACTION_CAPTION =
  'w-12 max-[358px]:w-11 text-center text-[10px] leading-tight font-medium whitespace-nowrap text-white/90 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]'
export const HERO_OVERVIEW_TEXT =
  'mt-1 line-clamp-2 w-full max-w-2xl text-sm leading-relaxed text-white/85 drop-shadow-sm sm:line-clamp-3 lg:text-lg [@media(max-height:640px)]:line-clamp-1'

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
