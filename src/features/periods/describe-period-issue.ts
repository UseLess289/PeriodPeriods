import type { PeriodDatesIssue } from '../../domain/periods/period-dates'
import { formatCivilDate, type Locale } from '../shared/format-civil-date'

export function describePeriodIssue(issue: PeriodDatesIssue, locale: Locale): string {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  switch (issue.kind) {
    case 'missing-start':
      return text('Indique le premier jour.', 'Choose the first day.')
    case 'future-start':
    case 'future-end':
      return text('Choisis une date qui ne dépasse pas aujourd’hui.', 'Choose today or an earlier date.')
    case 'end-before-start':
      return text('Le dernier jour doit suivre le premier.', 'The last day cannot be before the first.')
    case 'overlap': {
      const start = formatCivilDate(issue.period.startDate, locale)
      return text(
        `Ces dates chevauchent les règles débutées le ${start}. Modifie plutôt cette période.`,
        `These dates overlap the period that started on ${start}. Edit that period instead.`,
      )
    }
  }
}
