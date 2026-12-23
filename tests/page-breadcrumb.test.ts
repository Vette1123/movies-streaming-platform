import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

// Google shows the breadcrumb in place of the URL; these nine had none.
it.each([
  ['advertise', 'page'],
  ['kodi', 'page'],
  ['press', 'page'],
  ['start', 'page'],
  ['support', 'page'],
  ['match-night', 'layout'],
  ['mood', 'layout'],
  ['reels', 'layout'],
  ['watch-together', 'layout'],
])('/%s carries its breadcrumb', (slug, file) => {
  expect(readFileSync(`app/${slug}/${file}.tsx`, 'utf8')).toMatch(
    new RegExp(`<PageBreadcrumb name="[^"]+" url="/${slug}" />`)
  )
})
