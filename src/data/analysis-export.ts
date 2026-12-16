import { daysBetweenCivilDates, getPeriodDuration, hasDailyObservation, pickDailyIntensities } from '../domain/periods'
import type { CivilDate, Period } from '../domain/periods'
import type { DayLog } from '../domain/days'

/** Day 0 is the first recorded start, or the first observation when no period is recorded. */
export function serializeAnalysisExport(
  periods: readonly Period[],
  dayLogs: readonly DayLog[],
  today: CivilDate,
): string {
  const starts = periods
    .filter(({ startDate }) => startDate <= today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
  const observations = dayLogs
    .filter((log) => log.date <= today && hasDailyObservation(log))
    .sort((a, b) => a.date.localeCompare(b.date))
  const origin = starts[0]?.startDate ?? observations[0]?.date
  return JSON.stringify(
    {
      version: 2,
      periods: starts.map((period) => ({
        startDay: daysBetweenCivilDates(origin, period.startDate),
        durationDays: getPeriodDuration(period),
        durationIsDefault: period.durationIsDefault,
      })),
      days: observations.map((log) => ({
        day: daysBetweenCivilDates(origin, log.date),
        flow: log.flow,
        headache: log.headache,
        ...pickDailyIntensities(log),
      })),
    },
    null,
    2,
  )
}
