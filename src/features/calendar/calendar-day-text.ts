import { daysBetweenCivilDates } from '../../domain/periods'
import type { CalendarDayDescription } from '../../domain/calendar/describe-calendar-day'
import type { Locale } from '../shared/format-civil-date'

/** One entry per visual state of the grid, in reading order. */
export const calendarLegendKeys = [
  'recorded',
  'estimated',
  'possible',
  'ovulatory',
  'follicular',
  'luteal',
  'observation',
] as const
export type CalendarLegendKey = (typeof calendarLegendKeys)[number]

export const calendarLegendLabels: Record<CalendarLegendKey, Record<Locale, string>> = {
  recorded: { fr: 'Règles notées', en: 'Logged period' },
  estimated: { fr: 'Règles estimées', en: 'Estimated period' },
  possible: { fr: 'Règles possibles', en: 'Possible period' },
  ovulatory: { fr: 'Ovulation estimée', en: 'Estimated ovulation' },
  follicular: { fr: 'Phase folliculaire estimée', en: 'Estimated follicular phase' },
  luteal: { fr: 'Phase lutéale estimée', en: 'Estimated luteal phase' },
  observation: { fr: 'Symptômes ou flux notés', en: 'Symptoms or flow logged' },
}

/** The band or line drawn for a day; assumed days look estimated because neither was entered. */
export function getCalendarMark(day: CalendarDayDescription): Exclude<CalendarLegendKey, 'observation'> | null {
  if (day.periodState === 'recorded') return 'recorded'
  if (day.periodState === 'assumed' || day.periodState === 'estimated') return 'estimated'
  if (day.periodState !== null) return 'possible'
  return day.phase
}

function describePeriodState(day: CalendarDayDescription, locale: Locale): string | null {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  switch (day.periodState) {
    case 'recorded':
      if (!day.isPeriodStart) return calendarLegendLabels.recorded[locale]
      return day.isFuture
        ? text('Début enregistré pour une date à venir', 'Recorded period start on a future date')
        : text('Début des règles noté', 'Period start logged')
    case 'assumed':
      return day.period?.durationIsDefault
        ? text('Durée supposée, dernier jour non noté', 'Assumed length, last day not logged')
        : text('Jour à venir, selon la durée enregistrée', 'Upcoming day, based on the recorded length')
    case 'estimated':
      return day.isPastEstimate
        ? text('Règles estimées, à une date déjà passée', 'Estimated period, on a date already past')
        : calendarLegendLabels.estimated[locale]
    case 'possible-early':
      return text(
        'Règles possibles si elles arrivent plus tôt que prévu',
        'Period possible if it comes earlier than estimated',
      )
    case 'possible-late':
      return text(
        'Règles possibles si elles arrivent plus tard que prévu',
        'Period possible if it comes later than estimated',
      )
    case null:
      return null
  }
}

function describePhase(day: CalendarDayDescription, locale: Locale): string | null {
  if (day.phase === null) return null
  if (day.phase !== 'ovulatory') return calendarLegendLabels[day.phase][locale]
  if (locale === 'en')
    return `${day.isOvulationCenter ? 'Estimated' : 'Possible'} ovulation, calculated from your dates`
  return `Ovulation ${day.isOvulationCenter ? 'estimée' : 'possible'}, calculée à partir de tes dates`
}

/** Everything the calendar knows about a day, in words. Empty when it knows nothing. */
export function describeDayInWords(day: CalendarDayDescription, locale: Locale): string[] {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  const count = day.period
    ? text(
        `Jour ${daysBetweenCivilDates(day.period.startDate, day.date) + 1} des règles`,
        `Period day ${daysBetweenCivilDates(day.period.startDate, day.date) + 1}`,
      )
    : day.cycleDay !== null
      ? text(`Jour ${day.cycleDay} du cycle`, `Cycle day ${day.cycleDay}`)
      : null
  return [
    count,
    describePeriodState(day, locale),
    describePhase(day, locale),
    day.hasObservation ? calendarLegendLabels.observation[locale] : null,
  ].filter((part) => part !== null)
}
