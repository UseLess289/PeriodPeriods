import { describe, expect, it } from 'vitest'
import type { Period } from './index'
import { findPeriodOnDate, findPeriodToEnd, resolvePeriodDates } from './period-dates'

const today = '2025-03-31'
const period = (startDate: string, durationDays: number, durationIsDefault?: true): Period => ({
  id: startDate,
  startDate,
  durationDays,
  ...(durationIsDefault ? { durationIsDefault } : {}),
  createdAt: '',
  updatedAt: '',
})

describe('period lookup', () => {
  const periods = [period('2025-03-01', 5), period('2025-03-04', 3)]

  it('prefers the latest start among overlapping periods', () => {
    expect(findPeriodOnDate(periods, '2025-03-03')).toBe(periods[0])
    expect(findPeriodOnDate(periods, '2025-03-04')).toBe(periods[1])
    expect(findPeriodOnDate(periods, '2025-03-07')).toBeUndefined()
  })

  it('offers to end a period for less than 14 days after its start', () => {
    expect(findPeriodToEnd(periods, '2025-03-17')).toBe(periods[1])
    expect(findPeriodToEnd(periods, '2025-03-18')).toBeUndefined()
    expect(findPeriodToEnd(periods, '2025-02-28')).toBeUndefined()
  })
})

describe('entered period dates', () => {
  it('assumes five days without an end, shortened by the next period', () => {
    expect(resolvePeriodDates([], { startDate: '2025-03-10', endDate: null }, today)).toEqual({
      dates: { startDate: '2025-03-10', durationDays: 5, durationIsDefault: true },
    })
    expect(
      resolvePeriodDates([period('2025-03-12', 4)], { startDate: '2025-03-10', endDate: null }, today),
    ).toMatchObject({ dates: { durationDays: 2 } })
  })

  it('keeps a recorded end when the start moves, and lets an assumed end follow', () => {
    const confirmed = period('2025-03-10', 4)
    expect(
      resolvePeriodDates([confirmed], { startDate: '2025-03-09', endDate: '2025-03-13' }, today, confirmed),
    ).toEqual({ dates: { startDate: '2025-03-09', durationDays: 5 } })
    const assumed = period('2025-03-10', 5, true)
    expect(resolvePeriodDates([assumed], { startDate: '2025-03-12', endDate: null }, today, assumed)).toEqual({
      dates: { startDate: '2025-03-12', durationDays: 5, durationIsDefault: true },
    })
  })

  it.each([
    ['', null, 'missing-start'],
    ['2025-04-01', null, 'future-start'],
    ['2025-03-10', '2025-03-09', 'end-before-start'],
    ['2025-03-30', '2025-04-01', 'future-end'],
    ['2025-03-21', null, 'overlap'],
    ['2025-03-18', '2025-03-20', 'overlap'],
  ])('rejects %s to %s as %s', (startDate, endDate, kind) => {
    const existing = period('2025-03-20', 3)
    expect(resolvePeriodDates([existing], { startDate, endDate }, today)).toMatchObject({ issue: { kind } })
  })

  it('accepts unchanged future dates and an older overlap when only the end is corrected', () => {
    const future = period('2025-04-10', 4)
    expect(resolvePeriodDates([future], { startDate: '2025-04-10', endDate: '2025-04-13' }, today, future)).toEqual({
      dates: { startDate: '2025-04-10', durationDays: 4 },
    })
    const older = period('2025-03-01', 5)
    const newer = period('2025-03-04', 5)
    expect(
      resolvePeriodDates([older, newer], { startDate: '2025-03-04', endDate: '2025-03-06' }, today, newer),
    ).toEqual({ dates: { startDate: '2025-03-04', durationDays: 3 } })
  })

  it('keeps a length whose end is beyond the calendar', () => {
    const giant = period('2025-03-10', Number.MAX_SAFE_INTEGER)
    expect(resolvePeriodDates([giant], { startDate: '2025-03-11', endDate: null }, today, giant)).toEqual({
      dates: { startDate: '2025-03-11', durationDays: Number.MAX_SAFE_INTEGER },
    })
  })
})
