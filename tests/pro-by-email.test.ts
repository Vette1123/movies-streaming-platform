import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  paidMailto,
  PRO_EMAIL,
  proMailto,
  SPONSOR_TIER_IDS,
  sponsorCheckoutUrl,
} from '@/config/support'
import { isInstallQuiet } from '@/lib/install-nudge'

// The Buy Me a Coffee account was suspended on 2026-11-06. Every link to it now
// sends money (or a supporter) to a dead page, so nothing live may name it.
// lessons/ and migrations/ are history and stay as written.
const BANNED =
  'buymeacoffee|buy me a coffee|/api/billing/bmc|BMC_WEBHOOK|bmc-widget|#bmc-'
const HISTORY = [':!lessons', ':!migrations', ':!docs/superpowers']
const SELF = 'tests/pro-by-email.test.ts'

/** Tracked text files outside history that match `pattern` (case-insensitive). */
function trackedHits(pattern: string): string[] {
  // git grep, not a readFileSync walk: -I skips binaries natively. The walk read
  // 31 MB of tracked .mp4/.wav as text and timed out (9.8 s) on 2026-11-25.
  const run = spawnSync(
    'git',
    [
      'grep',
      '-l',
      '-I',
      '-i',
      '-E',
      pattern,
      '--',
      '.',
      ...HISTORY,
      `:!${SELF}`,
    ],
    { encoding: 'utf8' }
  )
  // Exit 1 is "no match"; above 1 is a real error, which must not pass as clean.
  expect(run.status, run.stderr).not.toBeGreaterThan(1)
  return run.stdout.split('\n').filter(Boolean)
}

describe('Buy Me a Coffee is gone', () => {
  it('no tracked file outside history names it', () => {
    expect(trackedHits(BANNED)).toEqual([])
  })

  it('the scan finds a name that is there', () => {
    // Guards the guard: a broken pathspec or flag would make the test above
    // pass vacuously.
    expect(trackedHits('Reely Pro')).not.toEqual([])
  })
})

describe('proMailto', () => {
  it('addresses the Pro inbox with an encoded subject and body', () => {
    const href = proMailto('Yearly', 'a+b@example.com')
    expect(href.startsWith(`mailto:${PRO_EMAIL}?subject=`)).toBe(true)
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('subject')).toBe('Reely Pro — Yearly')
    expect(params.get('body')).toContain('a+b@example.com')
  })

  it('asks for the sign-in address when it is not known', () => {
    const params = new URLSearchParams(
      proMailto('Lifetime', null).split('?')[1]
    )
    expect(params.get('body')).toContain('The email I sign in to Reely with:')
  })
})

// 2026-12-21: every buy button was a mail to the owner, and 2 of the 31 people
// who followed a support link started a purchase.
describe('paying for a plan', () => {
  it('each plan opens its own checkout', () => {
    expect(sponsorCheckoutUrl('Yearly')).toBe(
      'https://github.com/sponsors/Vette1123/sponsorships?tier_id=680005'
    )
    expect(new Set(Object.values(SPONSOR_TIER_IDS)).size).toBe(3)
  })

  it('the "I have paid" mail names the account and skips the Gmail filter', () => {
    const params = new URLSearchParams(
      paidMailto('Yearly', 'a+b@example.com').split('?')[1]
    )
    // The filter answers "Reely Pro" with instructions to go and pay.
    expect(params.get('subject')).not.toMatch(/reely pro/i)
    expect(params.get('subject')).toContain('Yearly')
    expect(params.get('body')).toContain('a+b@example.com')
  })

  // 2026-12-22: the finish review. The button only opens a draft, some desktops
  // have no mail app, and the install bar covered the prices on a phone.
  it('says what "I have paid" does, and prints the address beside it', () => {
    const ladder = readFileSync('components/support/plan-ladder.tsx', 'utf8')
    expect(ladder).not.toMatch(/sends me your/)
    expect(ladder).toContain('once the payment shows')
    expect(ladder).toContain('{PRO_EMAIL}')
  })

  it('no install bar floats over the prices', () => {
    expect(isInstallQuiet('/support')).toBe(true)
    expect(readFileSync('components/pwa/install-prompt.tsx', 'utf8')).toContain(
      'if (isInstallQuiet(pathname)) return null'
    )
  })

  it('no buy button goes back to being a mail', () => {
    // A member changing plan, and a buyer with no GitHub account.
    expect(trackedHits('proMailto\\(').sort()).toEqual([
      'components/account/account-panel.tsx',
      'components/support/plan-ladder.tsx',
      'components/support/plan-view.tsx',
      'config/support.ts',
    ])
  })
})
