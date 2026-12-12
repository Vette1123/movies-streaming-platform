import { describe, expect, it } from 'vitest'

import type { Video } from '@/types/video'
import { pickTrailer, pickTrailerKey } from '@/lib/videos'

const video = (over: Partial<Video>): Video => ({
  id: `id-${over.key ?? 'key'}`,
  iso_639_1: 'en',
  iso_3166_1: 'US',
  key: 'key',
  name: 'Clip',
  site: 'YouTube',
  size: 1080,
  type: 'Trailer',
  official: true,
  published_at: '2024-01-01T00:00:00.000Z',
  ...over,
})

describe('pickTrailer', () => {
  it('returns undefined when there are no videos', () => {
    expect(pickTrailer()).toBeUndefined()
    expect(pickTrailer([])).toBeUndefined()
  })

  it('drops non-YouTube and key-less videos', () => {
    const videos = [video({ key: 'vimeo', site: 'Vimeo' }), video({ key: '' })]
    expect(pickTrailer(videos)).toBeUndefined()
  })

  it('skips a better-ranked clip it cannot embed', () => {
    const videos = [
      video({ key: 'vimeo', site: 'Vimeo' }),
      video({ key: 'teaser', type: 'Teaser' }),
    ]
    expect(pickTrailer(videos)?.key).toBe('teaser')
  })

  it('ranks official Trailer over unofficial Trailer over official Teaser', () => {
    const officialTeaser = video({ key: 'official-teaser', type: 'Teaser' })
    const unofficialTrailer = video({ key: 'fan-trailer', official: false })
    const officialTrailer = video({ key: 'official-trailer' })

    expect(
      pickTrailer([officialTeaser, unofficialTrailer, officialTrailer])?.key
    ).toBe('official-trailer')
    expect(pickTrailer([officialTeaser, unofficialTrailer])?.key).toBe(
      'fan-trailer'
    )
  })

  it('ranks an unofficial Teaser over a Clip, and an unknown type last', () => {
    const clip = video({ key: 'clip', type: 'Clip' })
    const fanTeaser = video({
      key: 'fan-teaser',
      type: 'Teaser',
      official: false,
    })
    const bts = video({ key: 'bts', type: 'Behind the Scenes' })

    expect(pickTrailer([clip, fanTeaser])?.key).toBe('fan-teaser')
    expect(pickTrailer([bts, clip])?.key).toBe('clip')
  })

  it('picks the most recently published within one tier', () => {
    const older = video({
      key: 'older',
      published_at: '2023-05-01T12:00:00.000Z',
    })
    const newer = video({
      key: 'newer',
      published_at: '2024-02-10T12:00:00.000Z',
    })

    expect(pickTrailer([older, newer])?.key).toBe('newer')
    expect(pickTrailer([newer, older])?.key).toBe('newer')
  })

  it('does not let a newer clip from a lower tier win', () => {
    const oldTrailer = video({
      key: 'old-trailer',
      published_at: '2020-01-01T00:00:00.000Z',
    })
    const newTeaser = video({
      key: 'new-teaser',
      type: 'Teaser',
      published_at: '2025-01-01T00:00:00.000Z',
    })

    expect(pickTrailer([newTeaser, oldTrailer])?.key).toBe('old-trailer')
  })

  it('does not reorder the input', () => {
    const videos = [
      video({ key: 'teaser', type: 'Teaser' }),
      video({ key: 'trailer' }),
    ]
    pickTrailer(videos)
    expect(videos.map((v) => v.key)).toEqual(['teaser', 'trailer'])
  })
})

describe('pickTrailerKey', () => {
  it('returns the key of the video pickTrailer picks', () => {
    const videos = [
      video({ key: 'teaser', type: 'Teaser' }),
      video({ key: 'fan-trailer', official: false }),
      video({ key: 'official-trailer' }),
    ]
    expect(pickTrailerKey(videos)).toBe(pickTrailer(videos)?.key)
    expect(pickTrailerKey(videos)).toBe('official-trailer')
  })

  it('returns undefined when nothing can be embedded', () => {
    expect(pickTrailerKey()).toBeUndefined()
    expect(pickTrailerKey([video({ site: 'Vimeo' })])).toBeUndefined()
  })
})
