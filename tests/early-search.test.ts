import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EARLY_SEARCH_SCRIPT, takeEarlySearch } from '@/lib/early-search'

const read = (file: string) => readFileSync(file, 'utf8')

// 2026-12-30: on a cold phone visit the search box was a grey placeholder until
// its code arrived, 0.9-1.9s after everything else answered, and a tap was lost.
describe('asking for search before its code has loaded', () => {
  let page: EventTarget
  let attributes: Set<string>

  const searchButton = {
    closest: (selector: string) =>
      selector === '[data-search-button]' ? {} : null,
  }
  const filmCard = { closest: () => null }

  const fire = (type: string, props: object = {}) => {
    const event = new Event(type, { cancelable: true })
    for (const [name, value] of Object.entries(props))
      Object.defineProperty(event, name, { value })
    page.dispatchEvent(event)
    return event
  }
  const click = (target: object) => fire('click', { target })
  const lit = () => attributes.has('data-search-waiting')

  beforeEach(() => {
    page = new EventTarget()
    attributes = new Set()
    vi.stubGlobal('window', page)
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
    vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page))
    vi.stubGlobal('document', {
      documentElement: {
        hasAttribute: (name: string) => attributes.has(name),
        removeAttribute: (name: string) => attributes.delete(name),
        toggleAttribute: (name: string, on: boolean) =>
          on ? attributes.add(name) : attributes.delete(name),
      },
    })
    new Function(EARLY_SEARCH_SCRIPT)()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('opens nothing when nobody asked', () => {
    click(filmCard)
    expect(takeEarlySearch()).toBe(false)
  })

  it('lights the button and keeps the tap until the palette takes it, once', () => {
    click(searchButton)
    expect(lit()).toBe(true)
    expect(takeEarlySearch()).toBe(true)
    expect(lit()).toBe(false)
    expect(takeEarlySearch()).toBe(false)
  })

  // Found in review: search opened over whatever the visitor had tapped next.
  it.each([
    ['a click anywhere else', () => click(filmCard)],
    ['Escape', () => fire('keydown', { key: 'Escape' })],
    ['Back', () => fire('popstate')],
    ['leaving the page', () => fire('pagehide')],
  ])('is taken back by %s', (_, moveOn) => {
    click(searchButton)
    moveOn()
    expect(lit()).toBe(false)
    expect(takeEarlySearch()).toBe(false)
  })

  it('takes the shortcut too, and leaves every other key alone', () => {
    expect(fire('keydown', { key: 'k', ctrlKey: true }).defaultPrevented).toBe(
      true
    )
    expect(lit()).toBe(true)
    expect(fire('keydown', { key: 'k' }).defaultPrevented).toBe(false)
    expect(fire('keydown', { key: 'Tab' }).defaultPrevented).toBe(false)
    expect(lit()).toBe(true)
    fire('keydown', { key: 'k', metaKey: true })
    expect(lit()).toBe(false)
  })

  it('stops listening once the palette is there', () => {
    takeEarlySearch()
    click(searchButton)
    expect(fire('keydown', { key: 'k', ctrlKey: true }).defaultPrevented).toBe(
      false
    )
    expect(lit()).toBe(false)
  })

  it('survives a click whose target is not an element', () => {
    click({})
    expect(takeEarlySearch()).toBe(false)
  })

  it('is wired: script in the head, button in the first HTML, palette takes it', () => {
    expect(read('app/layout.tsx')).toContain('__html: EARLY_SEARCH_SCRIPT')
    const header = read('components/layouts/header-search.tsx')
    expect(header).toContain('data-search-button')
    expect(header).toContain('in-data-search-waiting:border-primary!')
    expect(header).not.toContain('loading:')
    expect(header).toContain('onClick={() => openRef.current?.()}')
    expect(read('components/command-menu.tsx')).toContain(
      'if (takeEarlySearch()) setOpen(true)'
    )
  })
})
