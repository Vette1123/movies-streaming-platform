import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { refreshAccount } from '@/lib/account'
import { loadAccountData, loadLists } from '@/lib/account-load'
import { trackApiError } from '@/lib/analytics'
import { buildExport } from '@/lib/library-export'

vi.mock('@/lib/account', () => ({ refreshAccount: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ trackApiError: vi.fn() }))
vi.mock('@/lib/library-sync', () => ({ SYNCED_STORES: [{ key: 'saved' }] }))
vi.mock('@/hooks/use-local-storage', () => ({
  readStore: () => [{ id: 1 }],
}))

const LIST = { id: 'a', name: 'Weekend', items: [] }
const ACCOUNT = { email: 'a@example.com', name: 'A', signedIn: true }

const answer = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status }))
  )

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllGlobals())

describe('loadLists', () => {
  it('returns the lists, and an account with none is an empty answer', async () => {
    answer({ success: true, lists: [LIST] })
    expect(await loadLists('lists_load')).toEqual([LIST])
    answer({ success: true, lists: [] })
    expect(await loadLists('lists_load')).toEqual([])
    expect(trackApiError).not.toHaveBeenCalled()
  })

  it('never turns a server error into "no lists", and reports it', async () => {
    answer({ success: false }, 500)
    expect(await loadLists('lists_load')).toBeNull()
    expect(trackApiError).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'lists_load',
        status: 500,
        expected: false,
      })
    )
    expect(refreshAccount).not.toHaveBeenCalled()
  })

  it('reads a 200 without lists, or without JSON, as a failure', async () => {
    answer({ success: true })
    expect(await loadLists('lists_load')).toBeNull()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>', { status: 200 }))
    )
    expect(await loadLists('lists_load')).toBeNull()
  })

  it('treats being offline as a failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      })
    )
    expect(await loadLists('lists_load')).toBeNull()
  })
})

describe('loadAccountData', () => {
  it('settles the tab as signed out when the session has ended', async () => {
    answer({ success: false, error: 'Not signed in' }, 401)
    expect(
      await loadAccountData('/api/gifts', 'gifts_load', () => true)
    ).toBeNull()
    expect(refreshAccount).toHaveBeenCalledWith({ force: true })
    expect(trackApiError).toHaveBeenCalledWith(
      expect.objectContaining({ status: 401, expected: true })
    )
  })
})

describe('buildExport', () => {
  it('says so when the lists could not be read, and keeps the library', async () => {
    answer({ success: false }, 503)
    const { data, listsMissing } = await buildExport(ACCOUNT)
    expect(listsMissing).toBe(true)
    expect(data).not.toHaveProperty('lists')
    expect(data.library).toEqual({ saved: [{ id: 1 }] })
  })

  it('has the lists of anyone signed in, and asks nothing when signed out', async () => {
    answer({ success: true, lists: [LIST] })
    const full = await buildExport(ACCOUNT)
    expect(full.listsMissing).toBe(false)
    expect(full.data.lists).toEqual([LIST])

    const out = await buildExport({ ...ACCOUNT, signedIn: false })
    expect(out.listsMissing).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
