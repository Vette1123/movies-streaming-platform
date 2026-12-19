import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { NextUpItem } from '@/lib/nextup/routes'
import {
  MAX_CACHED_NEXT_UP_ACCOUNTS,
  rememberNextUp,
  useNextUp,
} from '@/hooks/use-next-up'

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

const asAccount = (email: string | null) => {
  const memory = new Map<string, string>()
  if (email) {
    memory.set('reely_profile', JSON.stringify({ email }))
  }
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
      removeItem: (key: string) => void memory.delete(key),
    },
  })
}

const probe = () => renderToStaticMarkup(createElement(Probe))

describe('the up-next queue across remounts', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('paints the last answer this visit on the first render', () => {
    rememberNextUp([film], 1)
    expect(probe()).toBe('<p>ready:1</p>')
  })

  it('forgets it when the visitor is no longer entitled', () => {
    rememberNextUp(null)
    expect(probe()).toBe('<p>loading:0</p>')
  })

  it('never shows one account the previous account’s queue', () => {
    asAccount('first@example.com')
    rememberNextUp([film], 1)
    expect(probe()).toBe('<p>ready:1</p>')

    asAccount('second@example.com')
    expect(probe()).toBe('<p>loading:0</p>')
    rememberNextUp([], 0)
    expect(probe()).toBe('<p>ready:0</p>')

    // The first account's answer is still there for when it signs back in.
    asAccount('first@example.com')
    expect(probe()).toBe('<p>ready:1</p>')
  })

  it('drops an account’s queue on sign-out without touching the others', () => {
    asAccount('kept@example.com')
    rememberNextUp([film], 1)
    asAccount('leaving@example.com')
    rememberNextUp([film], 1)
    rememberNextUp(null)
    expect(probe()).toBe('<p>loading:0</p>')

    asAccount('kept@example.com')
    expect(probe()).toBe('<p>ready:1</p>')
  })

  it('bounds how many accounts it remembers, evicting the oldest', () => {
    const emails = ['oldest', 'second', 'third', 'fourth', 'newest'].map(
      (name) => `${name}@example.com`
    )
    for (const email of emails) {
      asAccount(email)
      rememberNextUp([film], 1)
    }
    const last = MAX_CACHED_NEXT_UP_ACCOUNTS
    asAccount(emails[0])
    expect(probe()).toBe('<p>loading:0</p>')
    asAccount(emails[1])
    expect(probe()).toBe('<p>ready:1</p>')
    asAccount(emails[last])
    expect(probe()).toBe('<p>ready:1</p>')
  })
})
