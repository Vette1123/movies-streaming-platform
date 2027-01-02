// pnpm stream:chain: is the server a stalled viewer is hopped to a different
// provider, or just the dead one in a frame?
//
// Fetches each configured slot's embed page for one movie, lists the hosts it
// frames, and FAILS when a slot an automatic hop can land on (the next
// MAX_STALL_HOPS after the default) frames an earlier slot. A wrap further
// down the list only warns: a viewer reaches it by choosing, and sees it fail.
// Limit: reads the HTML a plain fetch gets. A page that injects its iframe
// from script is invisible here; the line prints "(own player or script)".

import { MAX_STALL_HOPS } from '../lib/player-hop.ts'
import {
  configuredSlots,
  embeddedHosts,
  rescueSlotsAfter,
  wrappedSlots,
} from './lib/stream-chain.mjs'
import { loadLocalEnv } from './load-env.mjs'

loadLocalEnv()

const MOVIE_ID = Number(process.argv[2] ?? 550)
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150 Safari/537.36'

const { configured, defaultSlot } = configuredSlots(process.env)

if (configured.length < 2) {
  console.error(`✗ ${configured.length} stream slot(s) configured; need 2+`)
  process.exit(1)
}

const rescueSlots = rescueSlotsAfter(
  configured.map((entry) => entry.slot),
  defaultSlot,
  MAX_STALL_HOPS
)

if (rescueSlots.length === 0) {
  console.error(
    `✗ the default, slot ${defaultSlot}, is the last one: a stalled viewer is moved nowhere`
  )
  process.exit(1)
}

async function embedsOf(url) {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,*/*;q=0.8',
        Referer: 'https://www.reely.space/',
      },
      signal: AbortSignal.timeout(15_000),
    })
    return {
      status: response.status,
      embeds: embeddedHosts(await response.text()),
    }
  } catch (error) {
    return { status: error.name, embeds: [] }
  }
}

const slots = await Promise.all(
  configured.map(async (entry) => {
    const url = `${entry.base}${entry.moviePath.replace('{id}', String(MOVIE_ID))}`
    const { status, embeds } = await embedsOf(url)
    return { slot: entry.slot, host: new URL(entry.base).host, status, embeds }
  })
)

for (const entry of slots) {
  const tag = rescueSlots.includes(entry.slot) ? ' (stall rescue)' : ''
  const frames = entry.embeds.join(', ') || '(own player or script)'
  console.log(
    `slot ${entry.slot}${tag}: ${entry.host} ${entry.status} → ${frames}`
  )
}

const wraps = wrappedSlots(slots)
for (const { slot, wraps: earlier } of wraps) {
  const mark = rescueSlots.includes(slot) ? '✗' : '!'
  console.log(`${mark} slot ${slot} frames slot ${earlier}'s player`)
}

const dependent = wraps.filter(({ slot }) => rescueSlots.includes(slot))
if (dependent.length) {
  console.error(
    `✗ stall rescue slot ${dependent.map(({ slot }) => slot).join(', ')} is not an independent server; reorder the slots`
  )
  process.exit(1)
}
console.log(
  `✓ stall rescue slots ${rescueSlots.join(', ')} are their own providers (${slots.length} slots checked)`
)
