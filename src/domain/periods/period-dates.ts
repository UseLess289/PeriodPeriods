import { tryAddCivilDays } from '../dates'
import { DEFAULT_PERIOD_DURATION, daysBetweenCivilDates, getPeriodDuration } from './index'
import type { CivilDate, NewPeriod, Period } from './index'

/** How long after a start the end of that period can be recorded in one step. */
const END_ENTRY_WINDOW_DAYS = 14

function latestStartedBy(periods: readonly Period[], date: CivilDate): Period | undefined {
  return periods
    .filter(({ startDate }) => startDate <= date)
    .reduce<Period | undefined>(
      (latest, period) => (latest && latest.startDate > period.startDate ? latest : period),
      undefined,
    )
}

export function findPeriodOnDate(periods: readonly Period[], date: CivilDate): Period | undefined {
  return latestStartedBy(
    periods.filter(
      (period) => period.startDate <= date && daysBetweenCivilDates(period.startDate, date) < getPeriodDuration(period),
    ),
    date,
  )
}

export function findPeriodToEnd(periods: readonly Period[], date: CivilDate): Period | undefined {
  const covering = findPeriodOnDate(periods, date)
  if (covering) return covering
  const latest = latestStartedBy(periods, date)
  return latest && daysBetweenCivilDates(latest.startDate, date) < END_ENTRY_WINDOW_DAYS ? latest : undefined
}

/** Null when the end was never given, or falls outside the supported calendar. */
export function getRecordedEndDate(period: Period): CivilDate | null {
  return period.durationIsDefault ? null : tryAddCivilDays(period.startDate, getPeriodDuration(period) - 1)
}

export type PeriodDatesIssue =
  | { readonly kind: 'missing-start' | 'future-start' | 'end-before-start' | 'future-end' }
  | { readonly kind: 'overlap'; readonly period: Period }

export type PeriodDatesResult =
  | { readonly dates: Pick<NewPeriod, 'startDate' | 'durationDays' | 'durationIsDefault'> }
  | { readonly issue: PeriodDatesIssue }

/** Turns the entered first and last days into stored dates, or explains why they cannot be saved. */
export function resolvePeriodDates(
  periods: readonly Period[],
  input: { readonly startDate: CivilDate; readonly endDate: CivilDate | null },
  today: CivilDate,
  current?: Period,
): PeriodDatesResult {
  const { startDate, endDate } = input
  const fail = (issue: PeriodDatesIssue): PeriodDatesResult => ({ issue })
  const currentEnd = current ? getRecordedEndDate(current) : null
  const startChanged = startDate !== current?.startDate
  const endChanged = endDate !== currentEnd

  if (startDate.length !== 10) return fail({ kind: 'missing-start' })
  if (startChanged && startDate > today) return fail({ kind: 'future-start' })
  if (endDate !== null && endDate < startDate) return fail({ kind: 'end-before-start' })
  if (endDate !== null && endChanged && (endDate.length !== 10 || endDate > today)) return fail({ kind: 'future-end' })

  if (current && !startChanged && !endChanged) {
    return {
      dates: {
        startDate,
        durationDays: getPeriodDuration(current),
        ...(current.durationIsDefault ? { durationIsDefault: true } : {}),
      },
    }
  }

  const others = periods.filter(({ id }) => id !== current?.id)
  // An older overlap must not prevent correcting the end of either period.
  const covering = startChanged ? findPeriodOnDate(others, startDate) : undefined
  if (covering) return fail({ kind: 'overlap', period: covering })
  const next = others
    .filter((period) => period.startDate > startDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  const daysUntilNext = next ? daysBetweenCivilDates(startDate, next.startDate) : Infinity

  // A recorded length whose end lies beyond the calendar has no last day to show or edit.
  const keepsUnrepresentableLength = current && !current.durationIsDefault && currentEnd === null && endDate === null
  if (endDate === null && !keepsUnrepresentableLength) {
    return {
      dates: { startDate, durationDays: Math.min(DEFAULT_PERIOD_DURATION, daysUntilNext), durationIsDefault: true },
    }
  }

  const durationDays = endDate === null ? getPeriodDuration(current!) : daysBetweenCivilDates(startDate, endDate) + 1
  if (next && durationDays > daysUntilNext) return fail({ kind: 'overlap', period: next })
  return { dates: { startDate, durationDays } }
}
