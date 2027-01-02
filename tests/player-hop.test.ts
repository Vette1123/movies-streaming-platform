import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  incidentFrom,
  isViewerChoice,
  MAX_STALL_HOPS,
  mayHopAfterStall,
  mayLeavePlayer,
  playbackAdvanced,
  rescueNoticeText,
  SILENT_REPORT_MS,
  silentIsFailure,
  skipReportFrom,
  stallNoticeText,
  titleUnplayable,
} from '@/lib/player-hop'

const source = (file: string) =>
  readFileSync(path.resolve(__dirname, '..', file), 'utf8')

describe('leaving the house player', () => {
  it('hops off a stream that never started', () => {
    expect(mayLeavePlayer({ sawPlayback: false, viewerChose: false })).toBe(
      true
    )
  })

  it('never moves somebody off a stream that has played', () => {
    expect(mayLeavePlayer({ sawPlayback: true, viewerChose: false })).toBe(
      false
    )
  })

  it('lets the viewer leave whenever they ask', () => {
    expect(mayLeavePlayer({ sawPlayback: true, viewerChose: true })).toBe(true)
  })

  it('counts moving progress as playback, not a resume position', () => {
    expect(playbackAdvanced(undefined, 540)).toBe(false)
    expect(playbackAdvanced(540, 540)).toBe(false)
    expect(playbackAdvanced(540, 545)).toBe(true)
  })

  it('keeps the guard in front of the hop', () => {
    const player = source('components/player/reely-player.tsx')
    const guard = player.indexOf('mayLeavePlayer({')
    const hop = player.indexOf('unavailableRef.current(')
    expect(guard).toBeGreaterThan(-1)
    expect(hop).toBeGreaterThan(guard)
  })

  it('counts a stuck viewer as a failure, for the tripwire', () => {
    const player = source('components/player/reely-player.tsx')
    expect(player).toMatch(/incident\?\.step === 'stuck'/)
    expect(player).toMatch(/reason: 'stuck'/)
  })

  it('saves a viewer choice as a choice, not as a stall', () => {
    const player = source('components/player/reely-player.tsx')
    expect(player).toMatch(/viewerChose \? 'switcher' : 'stall_auto'/)
  })
})

describe('saving a server', () => {
  it('saves what the viewer picked and nothing automatic', () => {
    expect(isViewerChoice('switcher')).toBe(true)
    expect(isViewerChoice('stall_auto')).toBe(false)
  })

  it('stops an automatic hop before any write', () => {
    const hook = source('hooks/use-stream-source.ts')
    const choice = hook.indexOf('const choice = isViewerChoice(via)')
    const guard = hook.indexOf('if (!choice) {')
    expect(choice).toBeGreaterThan(-1)
    expect(guard).toBeGreaterThan(choice)
    for (const write of [
      'writeJson(BY_TITLE_KEY',
      'writeJson(DEVICE_KEY',
      'savePrefs({ source',
    ]) {
      expect(hook.indexOf(write)).toBeGreaterThan(guard)
    }
  })
})

describe('skip reports', () => {
  it('keeps the two closed sets and nothing else', () => {
    expect(
      skipReportFrom({ segment: 'recap', how: 'auto', title: 'leak' })
    ).toEqual({ segment: 'recap', action: 'auto' })
  })

  it('drops anything outside them', () => {
    expect(skipReportFrom({ segment: 'credits', how: 'tap' })).toBeNull()
    expect(skipReportFrom({ segment: 'intro', how: 'https://x' })).toBeNull()
    expect(skipReportFrom({})).toBeNull()
  })
})

describe('incident reports', () => {
  it('keeps the fields a failure is diagnosed from', () => {
    expect(
      incidentFrom({
        step: 'reload',
        hls_type: 'networkError',
        hls_details: 'fragLoadError',
        http_status: 403,
        played: true,
        position_s: 528.4,
        buffer_s: 0.2,
        attempt: 1,
        online: true,
      })
    ).toEqual({
      step: 'reload',
      hls_type: 'networkError',
      hls_details: 'fragLoadError',
      http_status: 403,
      played: true,
      position_s: 528,
      buffer_s: 0,
      attempt: 1,
      online: true,
    })
  })

  it('refuses an unknown step', () => {
    expect(incidentFrom({ step: 'anything' })).toBeNull()
  })

  it('drops anything shaped like a URL', () => {
    const incident = incidentFrom({
      step: 'retry',
      hls_details: 'https://cdn.example/seg.ts?token=abc',
    })
    expect(incident?.hls_details).toBeUndefined()
  })
})

// One hop until 2027-01-02: 68 of 188 rescued visits met a second dead server
// and stopped there, with other servers never tried.
describe('mayHopAfterStall', () => {
  const may = (over: Partial<Parameters<typeof mayHopAfterStall>[0]>) =>
    mayHopAfterStall({ hops: 0, hasNext: true, painted: false, ...over })

  it('moves a stream off a dead server twice, then stops', () => {
    expect([0, 1, 2, 3].filter((hops) => may({ hops }))).toEqual([0, 1])
  })

  it('never moves past the last server', () => {
    expect(may({ hasNext: false })).toBe(false)
  })

  // A subtitle change reloads the house player; slow to return is not dead.
  it('never leaves a server that had the stream on screen', () => {
    expect(may({ painted: true })).toBe(false)
  })
})

describe('what the viewer reads above a dead player', () => {
  // A dead end is shown only when nothing further will be tried.
  it('never promises another try at a dead end', () => {
    const ends = Array.from({ length: MAX_STALL_HOPS + 1 }, (_, hops) =>
      stallNoticeText(hops)
    )
    expect(ends).toEqual([
      'This server is not responding',
      'Two servers did not respond',
      'Three servers did not respond',
    ])
  })

  it('says another server is being tried while one is', () => {
    for (let hops = 1; hops <= MAX_STALL_HOPS; hops += 1)
      expect(rescueNoticeText(hops)).toMatch(/trying/i)
    expect(rescueNoticeText(1)).not.toBe(rescueNoticeText(2))
  })
})

// A day's trial buys one title. When the title could not have played for
// anybody, that title is not what the trial bought, so it goes back — but only
// for reasons that belong to the title. Since 2026-12-09 most films exist only
// as HEVC 480p, which a browser with no HEVC decoder cannot decode, and that is
// exactly as much "nothing" as a title the provider does not carry.
describe('titleUnplayable', () => {
  it('hands the trial back when the provider carries nothing', () => {
    expect(titleUnplayable('no_stream')).toBe(true)
  })

  it('hands the trial back when this browser cannot decode the stream', () => {
    expect(titleUnplayable('codec_unsupported')).toBe(true)
  })

  it('keeps the trial spent when the dead end was the player\u2019s own', () => {
    expect(titleUnplayable('stream_error')).toBe(false)
    expect(titleUnplayable(undefined)).toBe(false)
  })
})

// `silent` was booked as a server failure 9 s after the frame painted, the
// same moment the escape offer appears. A working embed waiting for its own
// play button looks identical at 9 s, so from 2026-11-16 the default server's
// failure rate read 30-45% a day while its stalls never moved (2026-11-22).
describe('silentIsFailure', () => {
  it('is not a failure at the 9 s offer', () => {
    expect(silentIsFailure({ waitedMs: 9000, visible: true })).toBe(false)
  })

  it('is a failure once the viewer has waited the report window, watching', () => {
    expect(silentIsFailure({ waitedMs: SILENT_REPORT_MS, visible: true })).toBe(
      true
    )
  })

  it('is not a failure when the viewer looked away', () => {
    expect(
      silentIsFailure({ waitedMs: SILENT_REPORT_MS, visible: false })
    ).toBe(false)
  })

  it('waits several stall windows, not one', () => {
    expect(SILENT_REPORT_MS).toBeGreaterThanOrEqual(30_000)
  })
})

describe('the line above the picture', () => {
  const read = (path: string) => readFileSync(path, 'utf8')
  const switcher = read('components/player/source-switcher.tsx')

  it('belongs to the server the move went to, not to a pick made meanwhile', () => {
    expect(switcher).toContain('setRescueId(hop && next ? next.id : null)')
    expect(switcher).toContain('rescueId === currentId')
  })

  // --stalls counts a dead end from `hops`; a session's stalls mix two titles.
  it('sends how many moves a stalled stream had, and remembers what painted', () => {
    expect(switcher).toMatch(/reason: 'stall',\s+hops: hopped\.current/)
    expect(switcher).toMatch(
      /if \(loaded\) \{\s+paintedId\.current = currentId/
    )
  })

  it('starts again with each episode', () => {
    expect(read('components/details-hero.tsx')).toMatch(
      /<SourceSwitcher[^>]*?\skey=\{key\}/
    )
  })

  // A status region that arrives with its text is often not read out.
  it('is mounted before there is anything to say, and takes no room', () => {
    expect(switcher).not.toMatch(/\? <StallNotice>/)
    expect(switcher).toMatch(/role="status"[\s\S]{0,260}: 'sr-only'/)
    expect(read('components/player/player-stage.tsx')).toContain(
      'has-[[role=status]:empty:only-child]:pb-0'
    )
    // On a TV the bar hides after 5 s, unless the line says something.
    const styles = read('styles/globals.css')
    expect(styles).toContain("&:has([role='status']:not(:empty))")
    // Its clock starts at the first move: two more stalls, then 30 s to choose.
    const seconds = Number(
      styles.match(/tv-notice-away 300ms ease-out (\d+)s/)?.[1]
    )
    expect(seconds).toBe(MAX_STALL_HOPS * 9 + 30)
  })
})
