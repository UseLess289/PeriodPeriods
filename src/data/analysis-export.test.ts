import { describe, expect, it } from 'vitest'
import { serializeAnalysisExport } from './analysis-export'

describe('analysis export', () => {
  it('uses relative days and allowlists structured observations without personal metadata', () => {
    const metadata = { id: 'private-id', createdAt: '2025-01-01T12:00:00.000Z', updatedAt: '2025-01-02T12:00:00.000Z' }
    const output = serializeAnalysisExport(
      [
        {
          ...metadata,
          startDate: '2025-02-02',
          durationDays: 4,
        },
        {
          ...metadata,
          startDate: '2025-01-05',
          endDate: '2025-01-07',
          note: 'private note',
          symptoms: ['private symptom'],
        },
        { ...metadata, startDate: '2025-02-05' },
      ],
      [
        { date: '2025-02-01', fatigueIntensity: 2 },
        { date: '2025-02-03', flow: 'light' },
        { date: '2025-02-05', headache: true },
        { date: '2025-01-02', crampsIntensity: 1 },
        { date: '2025-01-05', headache: false },
      ],
      '2025-02-03',
    )

    expect(JSON.parse(output)).toEqual({
      version: 2,
      periods: [
        { startDay: 0, durationDays: 3 },
        { startDay: 28, durationDays: 4 },
      ],
      days: [
        { day: -3, crampsIntensity: 1 },
        { day: 0, headache: false },
        { day: 27, fatigueIntensity: 2 },
        { day: 29, flow: 'light' },
      ],
    })
  })

  it('starts from the first observation when no period is recorded', () => {
    const output = serializeAnalysisExport([], [{ date: '2025-02-03', fatigueIntensity: 1 }], '2025-02-03')
    expect(JSON.parse(output)).toEqual({ version: 2, periods: [], days: [{ day: 0, fatigueIntensity: 1 }] })
  })
})
