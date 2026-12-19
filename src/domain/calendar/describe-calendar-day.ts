import type { DayLog } from '../days'
import type { CivilDateRange, CyclePhaseName, CyclePhaseRanges } from '../forecast/estimate-cycle-phases'
import { daysBetweenCivilDates, hasDailyObservation } from '../periods'
import type { CivilDate, Period } from '../periods'
import { findPeriodOnDate } from '../periods/period-dates'

/**
 * - recorded: entered by the user
 * - assumed: covered by a recorded period, but this day itself was never confirmed
 * - estimated: part of the next period at its central date
 * - possible-early / possible-late: only if the next period comes before or after that date
 */
export type CalendarPeriodState = 'recorded' | 'assumed' | 'estimated' | 'possible-early' | 'possible-late'

export type CalendarDayDescription = {
  readonly date: CivilDate
  readonly isFuture: boolean
  readonly periodState: CalendarPeriodState | null
  /** The recorded period covering this day, whether the day is confirmed or assumed. */
  readonly period: Period | null
  readonly isPeriodStart: boolean
  /** The estimated start is before today and no later start was recorded. */
  readonly isPastEstimate: boolean
  /** Only set when no period state applies, so that a day carries a single message. */
  readonly phase: Exclude<CyclePhaseName, 'menstrual'> | null
  readonly isOvulationCenter: boolean
  readonly hasObservation: boolean
  readonly cycleDay: number | null
}

type CalendarContext = {
  readonly today: CivilDate
  readonly periods: readonly Period[]
  readonly observedDates: ReadonlySet<CivilDate>
  readonly phaseRanges: CyclePhaseRanges | null
}

export function getObservedDates(dayLogs: readonly DayLog[], today: CivilDate): Set<CivilDate> {
  return new Set(dayLogs.filter((log) => log.date <= today && hasDailyObservation(log)).map(({ date }) => date))
}

function isInRange(range: CivilDateRange | null | undefined, date: CivilDate): boolean {
  return Boolean(range && date >= range.startDate && date <= range.endDate)
}

function getPhase(ranges: CyclePhaseRanges | null, date: CivilDate): CalendarDayDescription['phase'] {
  // The whole possible window is shown for ovulation: a single day would look more certain than it is.
  if (isInRange(ranges?.ovulatory.possible, date) || isInRange(ranges?.ovulatory.expected, date)) return 'ovulatory'
  if (isInRange(ranges?.follicular.expected, date)) return 'follicular'
  if (isInRange(ranges?.luteal.expected, date)) return 'luteal'
  return null
}

function getPeriodState(
  date: CivilDate,
  period: Period | undefined,
  hasObservation: boolean,
  { today, phaseRanges }: CalendarContext,
): CalendarPeriodState | null {
  if (period) {
    const isConfirmed = date <= today && (!period.durationIsDefault || hasObservation)
    return date === period.startDate || isConfirmed ? 'recorded' : 'assumed'
  }
  const menstrual = phaseRanges?.menstrual
  if (isInRange(menstrual?.expected, date)) return 'estimated'
  if (!menstrual?.expected || !isInRange(menstrual.possible, date)) return null
  return date < menstrual.expected.startDate ? 'possible-early' : 'possible-late'
}

function getCycleDay(date: CivilDate, { today, periods, phaseRanges }: CalendarContext): number | null {
  const start = periods.reduce<CivilDate | null>(
    (latest, { startDate }) => (startDate <= date && (latest === null || startDate > latest) ? startDate : latest),
    null,
  )
  if (start === null || start > today) return null
  const nextStart = phaseRanges?.menstrual.expected?.startDate
  // Beyond today, counting only makes sense until the estimated next start.
  if (date > today && (nextStart === undefined || date >= nextStart)) return null
  return daysBetweenCivilDates(start, date) + 1
}

/** The one interpretation of a calendar date, shared by the grid, its legend and the day panel. */
export function describeCalendarDay(date: CivilDate, context: CalendarContext): CalendarDayDescription {
  const { today, periods, observedDates, phaseRanges } = context
  const period = findPeriodOnDate(periods, date)
  const hasObservation = observedDates.has(date)
  const periodState = getPeriodState(date, period, hasObservation, context)
  const phase = periodState === null ? getPhase(phaseRanges, date) : null
  const estimatedStart = phaseRanges?.menstrual.expected?.startDate

  return {
    date,
    isFuture: date > today,
    periodState,
    period: period ?? null,
    isPeriodStart: period?.startDate === date,
    isPastEstimate: periodState === 'estimated' && estimatedStart !== undefined && estimatedStart < today,
    phase,
    isOvulationCenter: phase === 'ovulatory' && isInRange(phaseRanges?.ovulatory.expected, date),
    hasObservation,
    cycleDay: getCycleDay(date, context),
  }
}
