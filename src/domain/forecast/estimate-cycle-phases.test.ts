import { describe, expect, it } from 'vitest'
import type { Period } from '../periods'
import { estimateNextPeriod } from './estimate-next-period'
import { estimateCyclePhaseRanges } from './estimate-cycle-phases'

function recordedPeriods(starts: string[], durations: number[] = []): Period[] {
  return starts.map((startDate, index) => ({
    id: `${index}`,
    startDate,
    durationDays: durations[index] ?? 5,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  }))
}

describe('calendar phase ranges', () => {
  it('builds a central cycle and a short ovulation window from low-confidence cycle history', () => {
    const periods = recordedPeriods(['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26'])
    const estimate = estimateNextPeriod(periods, '2025-03-26')
    expect(estimate.kind).toBe('low-confidence')
    if (estimate.kind === 'insufficient') throw new Error('Expected a cycle estimate')

    const phases = estimateCyclePhaseRanges(periods, estimate, '2025-03-26')

    expect(phases).toMatchObject({
      menstrual: {
        expected: { startDate: '2025-04-23', endDate: '2025-04-27' },
        possible: { startDate: '2025-04-23', endDate: '2025-04-27' },
      },
      follicular: {
        expected: { startDate: '2025-03-31', endDate: '2025-04-08' },
        possible: { startDate: '2025-03-31', endDate: '2025-04-09' },
      },
      ovulatory: {
        expected: { startDate: '2025-04-09', endDate: '2025-04-09' },
        possible: { startDate: '2025-04-08', endDate: '2025-04-10' },
      },
      luteal: {
        expected: { startDate: '2025-04-10', endDate: '2025-04-22' },
        possible: { startDate: '2025-04-09', endDate: '2025-04-22' },
      },
    })
  })

  it('uses the recent median period duration and recent cycle-start range', () => {
    const periods = recordedPeriods(
      ['2025-01-01', '2025-01-29', '2025-02-27', '2025-03-26', '2025-04-23', '2025-05-22', '2025-06-19'],
      [2, 3, 4, 5, 6, 7, 12],
    )
    const estimate = estimateNextPeriod(periods, '2025-06-19')
    expect(estimate.kind).toBe('range')
    if (estimate.kind !== 'range') throw new Error('Expected a cycle-start range')

    const phases = estimateCyclePhaseRanges(periods, estimate, '2025-06-19')

    expect(phases?.menstrual).toEqual({
      expected: { startDate: '2025-07-17', endDate: '2025-07-22' },
      possible: { startDate: '2025-07-16', endDate: '2025-07-23' },
    })
    expect(phases?.ovulatory).toEqual({
      expected: { startDate: '2025-07-03', endDate: '2025-07-03' },
      possible: { startDate: '2025-07-02', endDate: '2025-07-04' },
    })
  })

  it('ignores future-recorded periods when choosing the last period and duration median', () => {
    const periods = recordedPeriods(
      ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26', '2025-04-23'],
      [2, 3, 4, 6, 14],
    )
    const estimate = estimateNextPeriod(periods, '2025-03-26')
    if (estimate.kind === 'insufficient') throw new Error('Expected a cycle estimate')

    const phases = estimateCyclePhaseRanges(periods, estimate, '2025-03-26')

    expect(phases?.menstrual.expected).toEqual({ startDate: '2025-04-23', endDate: '2025-04-26' })
    expect(phases?.follicular.expected?.startDate).toBe('2025-04-01')
  })

  it('returns no predicted phases without a recorded past period', () => {
    const periods = recordedPeriods(['2025-04-23'])
    const estimate = {
      kind: 'low-confidence' as const,
      cycleCount: 3,
      usedCycles: 3,
      medianCycleLength: 28,
      uncertaintyDays: 2,
      predictedStartDate: '2025-04-23',
      isPast: false,
    }

    expect(estimateCyclePhaseRanges(periods, estimate, '2025-03-26')).toBeNull()
  })

  it('suppresses phases that would precede or overlap the latest period', () => {
    const periods = recordedPeriods(['2025-01-01', '2025-01-07', '2025-01-13', '2025-01-19'])
    const estimate = estimateNextPeriod(periods, '2025-01-19')
    if (estimate.kind === 'insufficient') throw new Error('Expected a cycle estimate')
    const phases = estimateCyclePhaseRanges(periods, estimate, '2025-01-19')
    expect(phases?.menstrual.expected?.startDate).toBe('2025-01-25')
    for (const phase of ['follicular', 'ovulatory', 'luteal'] as const) {
      expect(phases?.[phase]).toEqual({ expected: null, possible: null })
    }
    periods[3].durationDays = Number.MAX_SAFE_INTEGER
    expect(estimateCyclePhaseRanges(periods, estimate, '2025-01-19')).toBeNull()
  })

  it('omits an unrepresentable projected duration without throwing or changing the history', () => {
    const periods = recordedPeriods(
      ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26'],
      [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 5],
    )
    const estimate = estimateNextPeriod(periods, '2025-03-26')
    if (estimate.kind === 'insufficient') throw new Error('Expected a cycle estimate')
    const phases = estimateCyclePhaseRanges(periods, estimate, '2025-03-26')
    expect(phases?.menstrual).toEqual({ expected: null, possible: null })
    expect(periods[0].durationDays).toBe(Number.MAX_SAFE_INTEGER)
  })
})
