import { describe, expect, it } from 'vitest'

import { isAppRoute } from '@/lib/app-route'

describe('isAppRoute', () => {
  it.each(['/', '/start', '/lists', '/movies/550', '/people?page=2'])(
    '%s is a page next/link can route to',
    (href) => {
      expect(isAppRoute(href)).toBe(true)
    }
  )

  it.each([
    '/rss.xml',
    '/sitemap.xml',
    'https://example.com/',
    '//cdn.example.com/x',
    'mailto:a@b.c',
  ])('%s is not, so it gets a plain <a> and no prefetch', (href) => {
    expect(isAppRoute(href)).toBe(false)
  })
})
