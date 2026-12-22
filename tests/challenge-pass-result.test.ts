import { describe, expect, it } from 'vitest'

import { passResult } from '@/lib/challenge-hop'

describe('passResult', () => {
  it('claims nothing for a hop, whose result is not known yet', () => {
    expect(passResult({ how: 'hop', ok: true, ms: 0 })).toBeUndefined()
  })

  it('reports a finished check as it ended', () => {
    expect(passResult({ how: 'hidden', ok: true, ms: 9 })).toBe('ok')
    expect(passResult({ how: 'shown', ok: false, ms: 9 })).toBe('failed')
    expect(passResult({ how: 'dismissed', ok: false, ms: 9 })).toBe('denied')
  })
})
