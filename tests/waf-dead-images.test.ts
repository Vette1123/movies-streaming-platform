import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { OG_CARD_IMAGE_PATH } from '@/lib/og/mosaic'

// The firewall drops every .jpg path, because the export holds none. On
// 2026-12-27 the share card moved to /api/og/card.jpg and that rule answered it
// 403, so every shared list and profile lost its picture until this exemption.
const source = readFileSync('scripts/cf-waf-setup.mjs', 'utf8')
const constant = (name: string) =>
  source.match(new RegExp(`const ${name} = '([^']+)'`))?.[1]

describe('the firewall and the share card', () => {
  it('does not drop our own card as a dead image', () => {
    const prefix = constant('OG_CARD_PREFIX')
    expect(OG_CARD_IMAGE_PATH.startsWith(prefix ?? '?')).toBe(true)

    const rule = source.slice(source.indexOf('const DEAD_EXTENSION_EXPR'))
    expect(rule.slice(0, rule.indexOf('\n\n'))).toContain(
      'not starts_with(http.request.uri.path, "${OG_CARD_PREFIX}")'
    )
  })

  // The Worker's own fetches pass this zone's rules too. `wsrv.nl/?url=…` is the
  // path `/`, so without a host the homepage rule gave every picture one slot.
  it('caches our pages only, never what the Worker fetches elsewhere', () => {
    expect(source).toContain(
      'const OUR_HOSTS = `ends_with(http.host, "${ZONE_NAME}")`'
    )
    expect(source).toMatch(/const CACHEABLE_EXPR = `\$\{OUR_HOSTS\} and /)
  })
})
