import { afterEach, describe, expect, it, vi } from 'vitest'

import { localDayNumber } from '@/lib/local-day'

const DAY = 86_400_000
const HOUR = 3_600_000

// 2026-01-01T00:00:00Z is day 20454 since the epoch.
const JAN_1 = Date.UTC(2026, 0, 1)
const JAN_1_DAY = 20454

describe('localDayNumber', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('counts days since the epoch at UTC midnight with offset 0', () => {
    expect(localDayNumber(0, 0)).toBe(0)
    expect(localDayNumber(DAY, 0)).toBe(1)
    expect(localDayNumber(JAN_1, 0)).toBe(JAN_1_DAY)
  })

  it('keeps California (offset 480) on the previous local day after UTC rolls over', () => {
    // 23:30 UTC on Jan 1 is 15:30 on Jan 1 in California.
    expect(localDayNumber(JAN_1 + 23.5 * HOUR, 480)).toBe(JAN_1_DAY)
    // 00:30 UTC on Jan 2 is a new UTC day, but still 16:30 on Jan 1 locally.
    expect(localDayNumber(JAN_1 + 24.5 * HOUR, 0)).toBe(JAN_1_DAY + 1)
    expect(localDayNumber(JAN_1 + 24.5 * HOUR, 480)).toBe(JAN_1_DAY)
  })

  it('rolls Cairo (offset -120) to the next day before UTC does', () => {
    // 03:00 on Jan 2 in Cairo is 01:00 UTC on Jan 2.
    expect(localDayNumber(JAN_1 + 25 * HOUR, -120)).toBe(JAN_1_DAY + 1)
    // 22:30 UTC on Jan 1 is still Jan 1 in UTC, but 00:30 on Jan 2 in Cairo.
    expect(localDayNumber(JAN_1 + 22.5 * HOUR, 0)).toBe(JAN_1_DAY)
    expect(localDayNumber(JAN_1 + 22.5 * HOUR, -120)).toBe(JAN_1_DAY + 1)
  })

  it.each([
    { zone: 'UTC', offsetMinutes: 0 },
    { zone: 'California', offsetMinutes: 480 },
    { zone: 'Cairo', offsetMinutes: -120 },
    { zone: 'India', offsetMinutes: -330 },
  ])(
    'changes day exactly at local midnight in $zone ($offsetMinutes)',
    ({ offsetMinutes }) => {
      // Local midnight starting Jan 2, as a UTC instant.
      const midnight = JAN_1 + DAY + offsetMinutes * 60_000

      expect(localDayNumber(midnight - 1, offsetMinutes)).toBe(JAN_1_DAY)
      expect(localDayNumber(midnight, offsetMinutes)).toBe(JAN_1_DAY + 1)
      expect(localDayNumber(midnight + 1, offsetMinutes)).toBe(JAN_1_DAY + 1)
    }
  )

  it('rounds down before the epoch', () => {
    expect(localDayNumber(-1, 0)).toBe(-1)
    expect(localDayNumber(Date.UTC(1969, 11, 31, 12), 0)).toBe(-1)
  })

  it('defaults to the current time and the runtime zone offset', () => {
    vi.useFakeTimers()
    vi.setSystemTime(JAN_1 + 24.5 * HOUR)
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(480)

    expect(localDayNumber()).toBe(JAN_1_DAY)
  })
})
