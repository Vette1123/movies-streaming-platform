import { describe, expect, it } from 'vitest'

import {
  AMBIENT_TRAILER_ALLOW,
  embedAllow,
  STREAM_EMBED_ALLOW,
  YOUTUBE_EMBED_ALLOW,
} from '@/lib/embed-policy'

const AD_TECH_DENIALS = [
  "browsing-topics 'none'",
  "attribution-reporting 'none'",
  "join-ad-interest-group 'none'",
  "run-ad-auction 'none'",
  "interest-cohort 'none'",
]

const parseTokens = (allow: string) =>
  allow.split('; ').map((entry) => entry.trim())

describe('embedAllow', () => {
  it('joins granted features with "; " and appends the shared ad-tech denials', () => {
    const policy = embedAllow(['autoplay', 'fullscreen'])
    const expectedTail = AD_TECH_DENIALS.join('; ')

    expect(policy).toBe(`autoplay; fullscreen; ${expectedTail}`)
    expect(policy.endsWith(expectedTail)).toBe(true)
  })

  it('includes every ad-tech denial in all exported embed policies', () => {
    for (const policy of [
      STREAM_EMBED_ALLOW,
      YOUTUBE_EMBED_ALLOW,
      AMBIENT_TRAILER_ALLOW,
    ]) {
      const tokens = parseTokens(policy)
      for (const denial of AD_TECH_DENIALS) {
        expect(tokens).toContain(denial)
      }
    }
  })
})

describe('exported embed allow strings', () => {
  it('never grants motion-sensor fingerprinting APIs on any embed', () => {
    for (const policy of [
      STREAM_EMBED_ALLOW,
      YOUTUBE_EMBED_ALLOW,
      AMBIENT_TRAILER_ALLOW,
    ]) {
      const tokens = parseTokens(policy)
      expect(tokens).not.toContain('accelerometer')
      expect(tokens).not.toContain('gyroscope')
    }
  })

  it('withholds clipboard-write from streaming and ambient trailer embeds', () => {
    expect(parseTokens(STREAM_EMBED_ALLOW)).not.toContain('clipboard-write')
    expect(parseTokens(AMBIENT_TRAILER_ALLOW)).not.toContain('clipboard-write')
  })

  it('grants only playback capabilities on the streaming embed', () => {
    const tokens = parseTokens(STREAM_EMBED_ALLOW)
    expect(tokens.slice(0, 4)).toEqual([
      'autoplay',
      'encrypted-media',
      'fullscreen',
      'picture-in-picture',
    ])
  })

  it('keeps YouTube share capabilities while still denying ad-tech and motion sensors', () => {
    const tokens = parseTokens(YOUTUBE_EMBED_ALLOW)
    expect(tokens).toContain('clipboard-write')
    expect(tokens).toContain('web-share')
    expect(tokens).toContain('fullscreen')
  })

  it('never grants fullscreen, clipboard-write or web-share on the ambient trailer', () => {
    const tokens = parseTokens(AMBIENT_TRAILER_ALLOW)
    expect(tokens).not.toContain('fullscreen')
    expect(tokens).not.toContain('clipboard-write')
    expect(tokens).not.toContain('web-share')
    expect(tokens.slice(0, 2)).toEqual(['autoplay', 'encrypted-media'])
  })
})
