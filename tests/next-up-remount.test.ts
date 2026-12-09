import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { NextUpItem } from '@/lib/nextup/routes'
import { rememberNextUp, useNextUp } from '@/hooks/use-next-up'

// "Pick up where you left off" vanished on every return to the homepage: each
// mount started from an empty queue and waited on /api/next-up, so Back showed
// no row for 200ms-2s and then shoved the page down when it arrived.

const film: NextUpItem = {
  id: '550',
  kind: 'movie',
  name: 'Fight Club',
  poster_path: null,
  href: '/movies/550',
}

function Probe() {
  const { items, state } = useNextUp(false)
  return createElement('p', null, `${state}:${items.length}`)
}

describe('the up-next queue across remounts', () => {
  it('paints the last answer this visit on the first render', () => {
    rememberNextUp([film], 1)
    expect(renderToStaticMarkup(createElement(Probe))).toBe('<p>ready:1</p>')
  })

  it('forgets it when the visitor is no longer entitled', () => {
    rememberNextUp(null)
    expect(renderToStaticMarkup(createElement(Probe))).toBe('<p>loading:0</p>')
  })
})
