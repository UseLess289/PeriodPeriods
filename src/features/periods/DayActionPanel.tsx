import { useState } from 'react'
import { findPeriodOnDate, findPeriodToEnd, getRecordedEndDate } from '../../domain/periods/period-dates'
import type { CivilDate, Period } from '../../domain/periods'
import { formatCivilDate, type Locale } from '../shared/format-civil-date'
import { EventError, EventHeading } from './EventDialog'

type Props = {
  readonly locale: Locale
  readonly today: CivilDate
  readonly initialDate: CivilDate
  readonly periods: readonly Period[]
  readonly onCancel: () => void
  readonly onLogSymptoms: (date: CivilDate) => void
  readonly onStartPeriod: (date: CivilDate) => void
  readonly onEditPeriod: (period: Period) => void
  readonly onEndPeriod: (period: Period, date: CivilDate) => Promise<string | null>
}

export function DayActionPanel({
  locale,
  today,
  initialDate,
  periods,
  onCancel,
  onLogSymptoms,
  onStartPeriod,
  onEditPeriod,
  onEndPeriod,
}: Props) {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  const [date, setDate] = useState(initialDate)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const isFuture = date > today
  const isUsable = date.length === 10 && !isFuture
  const current = isUsable ? findPeriodOnDate(periods, date) : undefined
  const candidate = isUsable ? findPeriodToEnd(periods, date) : undefined
  const toEnd = candidate && getRecordedEndDate(candidate) !== date ? candidate : undefined
  const since = (period: Period) =>
    text(
      `Règles débutées le ${formatCivilDate(period.startDate, locale)}`,
      `Period started on ${formatCivilDate(period.startDate, locale)}`,
    )

  async function endPeriod(period: Period) {
    if (saving) return
    setSaving(true)
    setError(null)
    const issue = await onEndPeriod(period, date)
    setSaving(false)
    setError(issue)
  }

  return (
    <div className="event-panel">
      <EventHeading
        title={text('Que veux-tu noter ?', 'What would you like to log?')}
        cancelLabel={text('Annuler', 'Cancel')}
        disabled={saving}
        onCancel={onCancel}
      />
      <div className="event-content">
        <div className="event-field">
          <label htmlFor="event-day">{text('Jour', 'Day')}</label>
          <input
            id="event-day"
            name="event-day"
            type="date"
            autoComplete="off"
            max={today}
            value={date}
            disabled={saving}
            onChange={(event) => {
              setDate(event.target.value)
              setError(null)
            }}
          />
        </div>
        {isUsable ? (
          <div className="event-actions">
            <button className="event-action" type="button" disabled={saving} onClick={() => onLogSymptoms(date)}>
              {text('Noter des symptômes', 'Log symptoms')}
            </button>
            {!current && (
              <button className="event-action" type="button" disabled={saving} onClick={() => onStartPeriod(date)}>
                {text('Mes règles ont commencé ce jour', 'My period started this day')}
              </button>
            )}
            {toEnd && (
              <button className="event-action" type="button" disabled={saving} onClick={() => void endPeriod(toEnd)}>
                {text('Dernier jour des règles', 'Last day of my period')}
                <small>{since(toEnd)}</small>
              </button>
            )}
            {current && (
              <button className="event-action" type="button" disabled={saving} onClick={() => onEditPeriod(current)}>
                {text('Modifier ces règles', 'Edit this period')}
                <small>{since(current)}</small>
              </button>
            )}
          </div>
        ) : (
          <p className="field-hint">
            {isFuture
              ? text('Choisis une date qui ne dépasse pas aujourd’hui.', 'Choose today or an earlier date.')
              : text('Choisis un jour.', 'Choose a day.')}
          </p>
        )}
        <EventError message={error} />
      </div>
    </div>
  )
}
