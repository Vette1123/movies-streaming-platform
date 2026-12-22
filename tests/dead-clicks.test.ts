import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { silentNoticeText } from '@/lib/player-hop'

// PostHog dead clicks, December 2026: two things that looked pressable and
// ignored the tap. The browser proves the look; this pins the cause.
const read = (file: string) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')

describe('nothing looks like a button and ignores the tap', () => {
  it('the server notice is a caption, not shaped like the pills under it', () => {
    const source = read('components/player/source-switcher.tsx')
    const notice = source.slice(
      source.indexOf('function StallNotice'),
      source.indexOf('function ProMark')
    )
    expect(notice).toContain('role="status"')
    expect(notice).not.toMatch(/rounded-full|\bring-1\b|pointer-events-auto/)
  })

  it('a silent frame is not blamed on the server: it may want its play button', () => {
    expect(silentNoticeText()).toMatch(/tap play/i)
    expect(silentNoticeText()).not.toMatch(/server/i)
  })

  it('the install card answers a tap on iOS too', () => {
    const source = read('components/pwa/install-prompt.tsx')
    expect(source).toContain('onClick={needsIosHint ? toggleSteps : install}')
    // Above the stretched button, or tapping a step closes the steps.
    expect(source).toContain('className="relative z-10 basis-full list-decimal')
    // The stretched button itself must not be behind a platform check.
    expect(source).not.toMatch(
      /\{!needsIosHint && \(\s*<button[^]{0,160}absolute inset-0/
    )
  })
})

describe('install card on a very small screen', () => {
  // A 320px phone at 200% zoom is 160px wide: the full card filled most of it.
  it('drops the tile and the second line under 14rem', () => {
    const source = readFileSync('components/pwa/install-prompt.tsx', 'utf8')
    expect(source.match(/max-\[14rem\]:hidden/g)).toHaveLength(2)
  })

  // An auto grid column grows to its widest child and widened the whole page,
  // which pushed the fixed card past the bottom edge.
  it('the footer column can shrink to the screen', () => {
    const source = readFileSync('components/layouts/footer.tsx', 'utf8')
    expect(source).toContain('container grid grid-cols-1 ')
  })
})
