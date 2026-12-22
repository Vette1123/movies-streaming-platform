import { describe, expect, it } from 'vitest'

import { detailQuery } from '@/lib/tmdb-append'

const BASE = 'credits,similar,recommendations,videos,images,alternative_titles'

const appendList = (query: string): string[] =>
  (new URLSearchParams(query).get('append_to_response') ?? '').split(',')

describe('detailQuery', () => {
  it('returns the base append list and the English image language with no argument', () => {
    expect(detailQuery()).toBe(
      `append_to_response=${BASE}&include_image_language=en`
    )
  })

  it('treats an empty extra list like no argument', () => {
    expect(detailQuery([])).toBe(detailQuery())
  })

  it('includes videos, images and recommendations in the base list', () => {
    expect(appendList(detailQuery())).toEqual(
      expect.arrayContaining(['videos', 'images', 'recommendations'])
    )
  })

  it('appends extra entries after the base ones, comma separated', () => {
    expect(detailQuery(['external_ids'])).toBe(
      `append_to_response=${BASE},external_ids&include_image_language=en`
    )
    expect(appendList(detailQuery(['external_ids', 'keywords']))).toEqual([
      ...BASE.split(','),
      'external_ids',
      'keywords',
    ])
  })

  it('keeps include_image_language=en once when extras are passed', () => {
    const params = new URLSearchParams(detailQuery(['external_ids']))
    expect(params.getAll('include_image_language')).toEqual(['en'])
  })

  it('does not carry extras into later calls', () => {
    detailQuery(['external_ids'])
    expect(detailQuery()).toBe(
      `append_to_response=${BASE}&include_image_language=en`
    )
  })
})
