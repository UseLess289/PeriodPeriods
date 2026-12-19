import { describe, expect, it } from 'vitest'
import { estimateCyclePhaseRanges } from '../forecast/estimate-cycle-phases'
import { estimateNextPeriod } from '../forecast/estimate-next-period'
import type { Period } from '../periods'
import { describeCalendarDay, getObservedDates } from './describe-calendar-day'

const period = (startDate: string, changes: Partial<Period> = {}): Period => ({
  id: startDate,
  startDate,
  durationDays: 5,
  durationIsDefault: true,
  createdAt: '2025-01-01T12:00:00.000Z',
  updatedAt: '2025-01-01T12:00:00.000Z',
  ...changes,
})

const confirmed = (startDate: string, durationDays: number): Period =>
  period(startDate, { durationDays, durationIsDefault: undefined })

function describer(periods: Period[], today: string, observed: string[] = []) {
  const estimate = estimateNextPeriod(periods, today)
  const phaseRanges = estimate.kind === 'insufficient' ? null : estimateCyclePhaseRanges(periods, estimate, today)
  const observedDates = getObservedDates(
    observed.map((date) => ({ date, crampsIntensity: 1 as const })),
    today,
  )
  return (date: string) => describeCalendarDay(date, { today, periods, observedDates, phaseRanges })
}

// Intervals of 28, 27 and 29 days: next start on 2025-04-23, give or take one day.
const history = ['2025-01-01', '2025-01-29', '2025-02-25', '2025-03-26'].map((date) => period(date))

describe('describeCalendarDay', () => {
  it('separates the recorded start from the days of a default duration', () => {
    const day = describer([period('2025-03-10')], '2025-03-20', ['2025-03-12'])
    expect(day('2025-03-10')).toMatchObject({ periodState: 'recorded', isPeriodStart: true, cycleDay: 1 })
    expect(day('2025-03-11').periodState).toBe('assumed')
    expect(day('2025-03-12')).toMatchObject({ periodState: 'recorded', hasObservation: true })
    expect(day('2025-03-14').periodState).toBe('assumed')
    expect(day('2025-03-15')).toMatchObject({ periodState: null, period: null, cycleDay: 6 })
  })

  it('treats every past day of a confirmed duration as recorded', () => {
    const day = describer([confirmed('2025-03-10', 5)], '2025-03-12')
    expect(day('2025-03-11').periodState).toBe('recorded')
    expect(day('2025-03-12').periodState).toBe('recorded')
    expect(day('2025-03-13').periodState).toBe('assumed')
  })

  it('places the margin before and after the estimated period', () => {
    const day = describer(history, '2025-04-01')
    expect(day('2025-04-21').periodState).toBeNull()
    expect(day('2025-04-22').periodState).toBe('possible-early')
    expect(day('2025-04-23').periodState).toBe('estimated')
    expect(day('2025-04-27').periodState).toBe('estimated')
    expect(day('2025-04-28').periodState).toBe('possible-late')
    expect(day('2025-04-29').periodState).toBeNull()
  })

  it('shows the whole ovulation window between the two longer phases', () => {
    const day = describer(history, '2025-04-01')
    expect(day('2025-04-05').phase).toBe('follicular')
    expect(day('2025-04-06')).toMatchObject({ phase: 'ovulatory', isOvulationCenter: false })
    expect(day('2025-04-09')).toMatchObject({ phase: 'ovulatory', isOvulationCenter: true })
    expect(day('2025-04-14').phase).toBe('ovulatory')
    expect(day('2025-04-15').phase).toBe('luteal')
    expect(day('2025-04-22').phase).toBeNull()
  })

  it('counts cycle days up to the estimated start, never beyond it', () => {
    const day = describer(history, '2025-04-01')
    expect(day('2025-04-22').cycleDay).toBe(28)
    expect(day('2025-04-23').cycleDay).toBeNull()
    expect(describer([period('2025-03-10')], '2025-03-20')('2025-03-21').cycleDay).toBeNull()
  })

  it('keeps counting past a missed estimate and flags it', () => {
    const day = describer(history, '2025-04-25')
    expect(day('2025-04-23')).toMatchObject({ periodState: 'estimated', isPastEstimate: true, cycleDay: 29 })
  })

  it('gives a future recorded start priority over the estimate', () => {
    const day = describer([...history, period('2025-04-23')], '2025-04-01')
    expect(day('2025-04-23')).toMatchObject({ periodState: 'recorded', isFuture: true, cycleDay: null })
    expect(day('2025-04-24').periodState).toBe('assumed')
  })

  it('has nothing to say without history', () => {
    expect(describer([], '2025-04-01')('2025-04-02')).toMatchObject({ periodState: null, phase: null, cycleDay: null })
  })

  it('handles a duration reaching beyond the calendar', () => {
    const day = describer([confirmed('2025-01-10', Number.MAX_SAFE_INTEGER)], '2025-03-20')
    expect(day('2025-03-20').periodState).toBe('recorded')
    expect(day('2025-03-21').periodState).toBe('assumed')
  })

  it('ignores observations dated after today', () => {
    expect(describer([], '2025-04-01', ['2025-04-02'])('2025-04-02').hasObservation).toBe(false)
  })
})
