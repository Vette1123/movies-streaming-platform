#!/usr/bin/env node
// Warm wsrv.nl's cache for the homepage's preloaded images (`pnpm images:warm`).
//
// cf-deploy runs the same warm-up after every deploy (scripts/lib/image-warm.mjs).
// This CLI is for running it by hand: with no argument it reads out/index.html
// if present, otherwise fetches the live homepage. Pass an HTML path or URL to
// warm another page.
//
//   pnpm images:warm
//   pnpm images:warm out/movies.html
//   pnpm images:warm https://www.reely.space/
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'

import { preloadImageUrls, warmImageUrls } from './lib/image-warm.mjs'
import { siteHeaders } from './lib/site-headers.mjs'

const LIVE_HOMEPAGE = 'https://www.reely.space/'

/** @param {string | undefined} arg */
async function loadHtml(arg) {
  if (arg && /^https?:\/\//i.test(arg)) {
    const res = await fetch(arg, { headers: siteHeaders() })
    if (!res.ok) throw new Error(`GET ${arg} → HTTP ${res.status}`)
    return res.text()
  }
  const file = arg || 'out/index.html'
  if (existsSync(file)) return readFile(file, 'utf8')
  if (arg) throw new Error(`no such file: ${arg}`)
  const res = await fetch(LIVE_HOMEPAGE, { headers: siteHeaders() })
  if (!res.ok) throw new Error(`GET ${LIVE_HOMEPAGE} → HTTP ${res.status}`)
  return res.text()
}

try {
  const html = await loadHtml(process.argv[2])
  const urls = preloadImageUrls(html)
  if (!urls.length) {
    console.log('no wsrv preload images found')
  } else {
    const result = await warmImageUrls(urls, {
      onResult: (r) => {
        if (!r.ok)
          console.log(`  FAIL ${r.status ?? ''} ${r.error ?? ''} ${r.url}`)
      },
    })
    console.log(
      `warmed ${result.ok}/${result.total} in ${result.elapsedMs} ms (${Math.round(result.bytes / 1024)} KB)`
    )
    if (result.failed.length) process.exitCode = 1
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
}
