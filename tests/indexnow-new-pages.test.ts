import { planIndexNow } from '@/scripts/lib/indexnow.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

const BASE = 'https://www.reely.space'
const map = (paths: string[]) =>
  `<urlset>${paths.map((p) => `<url><loc>${BASE}${p}</loc></url>`).join('')}</urlset>`
const page = '<html><head><title>x</title></head><body>x</body></html>'

afterEach(() => vi.unstubAllGlobals())

it('never asks the live site for a page this build is adding', async () => {
  const out = mkdtempSync(path.join(tmpdir(), 'indexnow-'))
  await mkdir(path.join(out, 'person'))
  writeFileSync(path.join(out, 'person/1.html'), page)
  writeFileSync(path.join(out, 'person/2.html'), page)
  writeFileSync(path.join(out, 'sitemap.xml'), map(['/person/1', '/person/2']))

  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(String(url))
    return new Response(
      String(url).includes('sitemap') ? map(['/person/1']) : page
    )
  })

  const plan = await planIndexNow({ outDir: out })
  expect(asked).toContain(`${BASE}/person/1`)
  expect(asked).not.toContain(`${BASE}/person/2`)
  expect([...(plan.changed ?? [])]).toEqual([[`${BASE}/person/2`, 'new']])
})
