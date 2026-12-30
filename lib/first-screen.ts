import { escapeHtml } from '@/lib/escape-html'
import { HERO_FACTS_DATE } from '@/lib/hero-box'
import { monthYear } from '@/lib/seo-facts'
import { chipVariants } from '@/components/ui/chip-variants'

interface FirstScreenTitle {
  title: string
  tagline?: string
  overview?: string
  original_language?: string
  adult?: boolean
  release_date?: string
  first_air_date?: string
  genres?: { id: number; name: string }[]
}

// Built once per isolate: a request only joins strings.
const LANGUAGE = chipVariants({ variant: 'outline', uppercase: true })
const ADULT = `<span class="${chipVariants({ variant: 'danger', uppercase: true })}">Adult</span>`
const GENRE = chipVariants({ variant: 'neutral' })
const TAG =
  '<svg class="size-3 text-primary opacity-70" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-tag"></use></svg>'

/**
 * What a tail page's loading screen says before React runs, as HTML for each
 * element marked `data-shell-text` (app/media-fallback/page.tsx).
 *
 * The screen used to be grey bars until hydration, so on a phone nothing could
 * be read for 3.3 s (p75, 2026-12-30) while the Worker already had the words.
 *
 * `facts` is HeroRatesInfos (components/header/hero-rates-info.tsx) without the
 * links: same chips, same widths, so the row wraps where the real one will and
 * the title above it stays put.
 */
export function firstScreen(media: FirstScreenTitle): Record<string, string> {
  const genres = (media.genres ?? []).map(
    ({ name }) => `<span class="${GENRE}">${TAG}${escapeHtml(name)}</span>`
  )
  const date = monthYear(media.release_date || media.first_air_date) || 'N/A'
  return {
    title: escapeHtml(media.title),
    tagline: escapeHtml(media.tagline),
    facts:
      `<span class="${LANGUAGE}">${escapeHtml(media.original_language)}</span>` +
      (media.adult ? ADULT : '') +
      `<p class="${HERO_FACTS_DATE}">${date}</p>${genres.join('')}`,
    overview: escapeHtml(media.overview),
  }
}
