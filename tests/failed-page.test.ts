import { describe, expect, it, vi } from 'vitest'

import { ApiError, isNotFound } from '@/lib/api-client'

import worker from '../cloudflare/worker.js'

// A database that fails, behind the pages people share.

vi.spyOn(console, 'error').mockImplementation(() => {})

const env = {
  DB: {
    prepare: () => {
      throw new Error('D1_ERROR: unavailable')
    },
    batch: () => {
      throw new Error('D1_ERROR: unavailable')
    },
  },
  ASSETS: {
    fetch: async (url: URL) =>
      new Response(`<html>${new URL(url).pathname}</html>`),
  },
}
const context = { waitUntil: () => {}, passThroughOnException: () => {} }

const open = (path: string, bindings: unknown = env): Promise<Response> =>
  (
    worker as unknown as {
      fetch: (r: Request, e: unknown, c: unknown) => Promise<Response>
    }
  ).fetch(new Request(`https://reely.space${path}`), bindings, context)

describe('a page whose database read fails', () => {
  it.each([
    ['/l/weekend-abc123', '/list-fallback'],
    ['/u/somebody', '/profile-fallback'],
  ])(
    '%s is a page that can ask again, not a line of JSON',
    async (path, shell) => {
      const response = await open(path)
      expect(response.status).toBe(503)
      expect(response.headers.get('Content-Type')).toContain('text/html')
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(response.headers.get('Retry-After')).toBeTruthy()
      expect(await response.text()).toContain(shell)
    }
  )

  it('is an error nothing may keep, on any other path', async () => {
    const files = { fetch: () => Promise.reject(new Error('assets down')) }
    const response = await open('/nothing-here', { ...env, ASSETS: files })
    expect(response.status).toBe(500)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('answers the API with an error nothing may keep', async () => {
    const response = await open('/api/list/weekend-abc123')
    expect(response.status).toBeGreaterThanOrEqual(500)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
  })
})

describe('isNotFound', () => {
  it('is only ever a 404', () => {
    expect(isNotFound(new ApiError(404, '/api/list/x'))).toBe(true)
    expect(isNotFound(new ApiError(503, '/api/list/x'))).toBe(false)
    expect(isNotFound(new TypeError('Failed to fetch'))).toBe(false)
  })
})
