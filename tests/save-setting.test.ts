import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { accountSnapshot, savePrefs, saveSetting } from '@/lib/account'

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/lib/analytics', () => ({
  trackAccountDeleted: vi.fn(),
  trackApiError: vi.fn(),
  trackPrefChanged: vi.fn(),
  trackSignedOut: vi.fn(),
}))

let status = 200
beforeEach(async () => {
  vi.clearAllMocks()
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!status) throw new TypeError('offline')
      return new Response('{}', { status })
    })
  )
  status = 200
  await savePrefs({ region: 'DE', digest: false })
})

const prefs = () => accountSnapshot().prefs

describe('saveSetting', () => {
  it('keeps a value the account kept', async () => {
    expect(await saveSetting({ region: 'EG' })).toBe(true)
    expect(prefs().region).toBe('EG')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each([500, 0])(
    'puts the old value back when the save fails (%i)',
    async (failure) => {
      status = failure
      const saving = saveSetting({ region: 'EG' })
      // On screen at once, as before.
      expect(prefs().region).toBe('EG')
      expect(await saving).toBe(false)
      expect(prefs()).toMatchObject({ region: 'DE', digest: false })
      expect(toast.error).toHaveBeenCalledOnce()
    }
  )

  it('leaves alone what was changed again in the meantime', async () => {
    status = 500
    const first = saveSetting({ region: 'EG' })
    status = 200
    void savePrefs({ region: 'FR', digest: true })
    await first
    expect(prefs()).toMatchObject({ region: 'FR', digest: true })
  })

  it('does not take back what was picked in the player', async () => {
    status = 500
    await savePrefs({ source: 'two' })
    expect(prefs().source).toBe('two')
    expect(toast.error).not.toHaveBeenCalled()
  })
})
