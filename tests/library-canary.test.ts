import { describe, expect, it } from 'vitest'

import { readCatalog, verdict } from '../scripts/library-canary.mjs'

describe('library canary catalog read', () => {
  it('passes an empty catalog: tier 0 simply stays out of the play path', () => {
    const r = readCatalog({ v: 1, titles: {} })
    expect(r.ok).toBe(true)
    expect(r.titles).toEqual([])
    expect(verdict([{ ok: r.ok }], [])).toEqual({ ok: true, failedTitles: 0 })
  })

  it('lists catalogued titles for the per-title walk', () => {
    const r = readCatalog({ titles: { 'movie:1': { path: 'a/master.m3u8' } } })
    expect(r.ok).toBe(true)
    expect(r.titles).toHaveLength(1)
  })

  it('fails a body that is not a catalog', () => {
    expect(readCatalog(null).ok).toBe(false)
    expect(readCatalog({}).ok).toBe(false)
    expect(readCatalog({ titles: [] }).ok).toBe(false)
  })
})
