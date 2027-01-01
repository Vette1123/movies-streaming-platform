import { uaName } from '@/scripts/cf-mix.mjs'
import { describe, expect, it } from 'vitest'

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'

describe('uaName', () => {
  // 2027-01-01: both read as "browser-ish", so 8,000 requests a day had no name.
  it.each([
    [
      'Mozilla/5.0 (compatible; Epochal-Search/1.0; +https://crawler.epochal.com)',
      'epochal-search',
    ],
    [
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; Reflectionbot/1.0) Safari/537.36',
      'reflectionbot',
    ],
    ['okhttp/4.12.0', 'okhttp'],
  ])('names a crawler nobody listed: %s', (ua, name) => {
    expect(uaName(ua)).toBe(name)
  })

  it('keeps the listed names', () => {
    expect(
      uaName(
        'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
      )
    ).toBe('googlebot')
  })

  it.each([
    CHROME,
    'Mozilla/5.0 (Linux; Android 14; CUBOT X70) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
    'Mozilla/5.0 (compatible; MSIE 10.0; Windows NT 6.2; Trident/6.0)',
  ])('a browser stays a browser: %s', (ua) => {
    expect(uaName(ua)).toBe('browser-ish')
  })

  it('an empty user agent is other', () => {
    expect(uaName('')).toBe('other')
    expect(uaName(undefined)).toBe('other')
  })
})
