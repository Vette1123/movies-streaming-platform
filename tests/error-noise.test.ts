import type { CaptureResult } from 'posthog-js'
import { describe, expect, it } from 'vitest'

import { ApiError } from '@/lib/api-client'
import {
  apiErrorStatus,
  isExpectedApiStatus,
  isUpstreamOutageStatus,
} from '@/lib/client-errors'
import { shouldDropException } from '@/lib/error-noise'

/**
 * The noise filter is the one piece of analytics code that can silently do the
 * wrong thing in either direction: too loose and every real regression is buried
 * under browser-extension noise, too tight and a genuine crash never reaches the
 * dashboard at all. Neither failure shows up in a browser — the page looks fine
 * both ways — so the rules are pinned here.
 */

const CHUNK = 'https://www.reely.space/_next/static/chunks/main-abc123.js'

const exception = (
  value: string,
  frames?: { filename?: string }[]
): CaptureResult =>
  ({
    event: '$exception',
    properties: {
      $exception_list: [
        {
          type: value.split(':')[0],
          value,
          ...(frames ? { stacktrace: { type: 'raw', frames } } : {}),
        },
      ],
    },
  }) as unknown as CaptureResult

describe('shouldDropException', () => {
  it('drops the removeChild collision in all three engines', () => {
    // A translator or extension moved a node out from under React's reconciler.
    // The frames ARE ours (react-dom), so only the wording identifies it.
    for (const value of [
      "NotFoundError: Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.",
      'NotFoundError: The object can not be found here.',
      'NotFoundError: Node.removeChild: The node to be removed is not a child of this node',
      // The same collision on the insert side (open on the board 2026-10-23).
      "NotFoundError: Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.",
      'NotFoundError: Node.insertBefore: Child to insert before is not a child of this node',
    ]) {
      expect(shouldDropException(exception(value, [{ filename: CHUNK }]))).toBe(
        true
      )
    }
  })

  it('drops a stack that names files, none of them ours', () => {
    // Injected code on iOS is attributed to the document url, which ships no
    // JavaScript of ours — this is the translator's mutual recursion.
    const event = exception('RangeError: Maximum call stack size exceeded.', [
      { filename: 'https://www.reely.space/tv-shows' },
      { filename: 'https://www.reely.space/support' },
    ])
    expect(shouldDropException(event)).toBe(true)
  })

  it('keeps the same error when one frame is ours', () => {
    const event = exception('RangeError: Maximum call stack size exceeded.', [
      { filename: 'https://www.reely.space/tv-shows' },
      { filename: CHUNK },
    ])
    expect(shouldDropException(event)).toBe(false)
  })

  it('keeps an error whose stack names no files at all', () => {
    expect(
      shouldDropException(exception('TypeError: x is not a function'))
    ).toBe(false)
    expect(
      shouldDropException(
        exception('TypeError: x is not a function', [
          {},
          { filename: 42 as never },
        ])
      )
    ).toBe(false)
  })

  it('drops stale-bundle and transport failures, keeps real ones', () => {
    expect(
      shouldDropException(exception('ChunkLoadError: Loading chunk 42 failed'))
    ).toBe(true)
    expect(shouldDropException(exception('TypeError: Failed to fetch'))).toBe(
      true
    )
    expect(
      shouldDropException(
        exception(
          "TypeError: Cannot read properties of undefined (reading 'id')",
          [{ filename: CHUNK }]
        )
      )
    ).toBe(false)
  })

  it('drops an abandoned view transition', () => {
    // The browser skipped a transition (a second navigation interrupted the
    // first). React 19.3 hangs .finally() off the transition's promises
    // without catching them, so the abort arrives as an unhandled rejection.
    // lib/view-transition.ts stops it at the source; this is the net under it.
    expect(
      shouldDropException(exception('AbortError: Transition was skipped'))
    ).toBe(true)
    expect(
      shouldDropException(
        exception('DOMException: Transition was skipped', [{ filename: CHUNK }])
      )
    ).toBe(true)
  })

  it('drops the link-scanner bridge rejection', () => {
    expect(
      shouldDropException(
        exception(
          'UnhandledRejection: Non-Error promise rejection captured with value: Object Not Found Matching Id:5, MethodName:update, ParamCount:4'
        )
      )
    ).toBe(true)
  })

  it('drops an empty, stackless error nothing can be learned from', () => {
    // 2026-12-09 (PostHog 01a25bab, GitHub #319): Edge on iOS, 9 at once, 0.8s
    // after the stall hop loaded a third-party embed. type "Error", value "",
    // no stacktrace key at all, synthetic and unhandled.
    const empty = {
      event: '$exception',
      properties: {
        $exception_list: [
          {
            type: 'Error',
            value: '',
            mechanism: { handled: false, synthetic: true, type: 'generic' },
          },
        ],
        $exception_types: ['Error'],
        $exception_values: [''],
      },
    } as unknown as CaptureResult
    expect(shouldDropException(empty)).toBe(true)
    // Any message, or any frame of ours, keeps it.
    expect(shouldDropException(exception('Error: boom'))).toBe(false)
    expect(shouldDropException(exception('', [{ filename: CHUNK }]))).toBe(
      false
    )
  })
})

describe('api error status', () => {
  it('reads the status off an ApiError only', () => {
    expect(apiErrorStatus(new ApiError(404, '/api/media/tv/9999999'))).toBe(404)
    expect(apiErrorStatus(new Error('boom'))).toBeUndefined()
    expect(apiErrorStatus('boom')).toBeUndefined()
  })

  it('treats 4xx as expected, except the two that mean "later"', () => {
    expect(isExpectedApiStatus(404)).toBe(true)
    expect(isExpectedApiStatus(403)).toBe(true)
    expect(isExpectedApiStatus(408)).toBe(false)
    expect(isExpectedApiStatus(429)).toBe(false)
    expect(isExpectedApiStatus(500)).toBe(false)
    expect(isExpectedApiStatus(undefined)).toBe(false)
  })

  it('a 503 is TMDB down (the Worker says so), not our fault, but still retried', () => {
    expect(isUpstreamOutageStatus(503)).toBe(true)
    expect(isUpstreamOutageStatus(500)).toBe(false)
    expect(isUpstreamOutageStatus(undefined)).toBe(false)
    expect(isExpectedApiStatus(503)).toBe(false)
  })

  it('carries the path and status in the message', () => {
    expect(new ApiError(404, '/api/media/tv/1').message).toBe(
      '/api/media/tv/1 failed: 404'
    )
  })
})
