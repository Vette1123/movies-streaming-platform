import { afterEach, describe, expect, it, vi } from 'vitest'

import { mosaicUrl } from '@/lib/og/mosaic'

import worker from '../cloudflare/worker.js'

// The picture a shared list shows. wsrv.nl draws it and bars every crawler, so
// the address in og:image has to be ours, with the finished JPG behind it.

const env = { ASSETS: { fetch: async () => new Response('', { status: 404 }) } }
const context = { waitUntil: () => {}, passThroughOnException: () => {} }

const open = (url: string): Promise<Response> =>
  (
    worker as unknown as {
      fetch: (r: Request, e: unknown, c: unknown) => Promise<Response>
    }
  ).fetch(new Request(url), env, context)

const card = () =>
  mosaicUrl(
    { title: 'Heist films', subtitle: '4 titles', posters: ['/a.jpg'] },
    'https://www.reely.space'
  ) ?? ''

afterEach(() => vi.unstubAllGlobals())

describe('the share card picture', () => {
  it('is the drawn JPG, served from the address the page names', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      asked.push(String(input))
      return new Response('jpg-bytes', {
        headers: { 'Content-Type': 'image/jpeg' },
      })
    })
    const response = await open(card())
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/jpeg')
    expect(response.headers.get('Cache-Control')).toContain('max-age=')
    expect(await response.text()).toBe('jpg-bytes')
    expect(asked).toHaveLength(1)
    expect(asked[0].startsWith('https://wsrv.nl/?url=')).toBe(true)
  })

  it.each([
    ['answers an error', async () => new Response('no', { status: 502 })],
    ['answers something else', async () => new Response('<html>')],
    ['does not answer', () => Promise.reject(new Error('down'))],
  ])('is the first poster when the renderer %s', async (_, renderer) => {
    vi.stubGlobal('fetch', renderer)
    const response = await open(card())
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toMatch(
      /^https:\/\/image\.tmdb\.org\/.*\/a\.jpg$/
    )
  })

  it('refuses a card with nothing to draw', async () => {
    const response = await open('https://www.reely.space/api/og/card.jpg?t=x')
    expect(response.status).toBe(400)
  })
})
