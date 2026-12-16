import { tryAddCivilDays } from '../dates'
import { assertValidCivilDate, DAILY_INTENSITIES, hasDailyObservation, pickDailyIntensities } from '../periods'
import type { CivilDate, DailyObservation } from '../periods'

/** Observations for one calendar date, independent of any period. */
export type DayLog = { date: CivilDate } & DailyObservation

/** Before storage version 4, observations were numbered from the start of a period. */
export type LegacyPeriodDay = { day: number } & DailyObservation

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function copyObservation(entry: DailyObservation): DailyObservation {
  return {
    ...(entry.flow === undefined ? {} : { flow: entry.flow }),
    ...(entry.headache === undefined ? {} : { headache: entry.headache }),
    ...pickDailyIntensities(entry),
  }
}

function assertValidObservation(entry: Record<string, unknown>): asserts entry is DailyObservation {
  if (entry.flow !== undefined && entry.flow !== 'light' && entry.flow !== 'medium' && entry.flow !== 'heavy') {
    throw new TypeError('Invalid daily flow')
  }
  if (entry.headache !== undefined && typeof entry.headache !== 'boolean') {
    throw new TypeError('Invalid headache value')
  }
  for (const key of DAILY_INTENSITIES) {
    const level = entry[key]
    if (level !== undefined && (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > 3)) {
      throw new RangeError(`${key} must be an integer from 1 to 3`)
    }
  }
}

export function copyValidatedDayLog(value: unknown): DayLog {
  if (!isRecord(value)) throw new TypeError('A day log must be an object')
  const { date, ...observation } = value
  assertValidCivilDate(date, 'date')
  assertValidObservation(observation)
  return { date, ...copyObservation(observation) }
}

export function copyValidatedLegacyDays(value: unknown, durationDays: number): LegacyPeriodDay[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new TypeError('dailyLogs must be an array')
  const seen = new Set<number>()
  return (value as unknown[]).map((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.day !== 'number' ||
      !Number.isSafeInteger(entry.day) ||
      entry.day < 1 ||
      entry.day > durationDays ||
      seen.has(entry.day)
    ) {
      throw new RangeError('Daily logs must refer to distinct days within the period')
    }
    const { day, ...observation } = entry
    assertValidObservation(observation)
    seen.add(day as number)
    return { day: day as number, ...copyObservation(observation) }
  })
}

/** A newer reading replaces both forms (older and current) of the same measure. */
function mergeDayLogs(older: DayLog, newer: DayLog): DayLog {
  const base = { ...older }
  if (newer.flow !== undefined || newer.flowIntensity !== undefined) {
    delete base.flow
    delete base.flowIntensity
  }
  if (newer.headache !== undefined || newer.headacheIntensity !== undefined) {
    delete base.headache
    delete base.headacheIntensity
  }
  return { ...base, ...newer }
}

/**
 * Moves period-relative observations to their calendar dates. When periods overlap,
 * the latest start wins for each measure, as the calendar already displayed it.
 */
export function convertLegacyDays(
  periods: readonly { readonly startDate: CivilDate; readonly dailyLogs?: readonly LegacyPeriodDay[] }[],
): DayLog[] {
  const days = new Map<CivilDate, DayLog>()
  for (const { startDate, dailyLogs } of [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate))) {
    for (const entry of dailyLogs ?? []) {
      const date = tryAddCivilDays(startDate, entry.day - 1)
      if (date === null || !hasDailyObservation(entry)) continue
      const log: DayLog = { date, ...copyObservation(entry) }
      const existing = days.get(date)
      days.set(date, existing ? mergeDayLogs(existing, log) : log)
    }
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date))
}
