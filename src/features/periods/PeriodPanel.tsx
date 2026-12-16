import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { DEFAULT_PERIOD_DURATION, daysBetweenCivilDates, getPeriodDuration } from '../../domain/periods'
import type { CivilDate, NewPeriod, Period } from '../../domain/periods'
import { getRecordedEndDate, resolvePeriodDates } from '../../domain/periods/period-dates'
import type { PeriodDatesIssue } from '../../domain/periods/period-dates'
import { formatCivilDate, type Locale } from '../shared/format-civil-date'
import { EventError, EventHeading } from './EventDialog'
import { describePeriodIssue } from './describe-period-issue'

type Props = {
  readonly locale: Locale
  readonly today: CivilDate
  readonly initialDate: CivilDate
  readonly period?: Period
  readonly periods: readonly Period[]
  readonly confirmingDelete: boolean
  readonly onConfirmingDelete: (confirming: boolean) => void
  readonly onCancel: () => void
  readonly onSave: (dates: NewPeriod, period?: Period) => Promise<string | null>
  readonly onDelete: (id: string) => Promise<string | null>
}

const startIssues: readonly PeriodDatesIssue['kind'][] = ['missing-start', 'future-start', 'overlap']

export function PeriodPanel({
  locale,
  today,
  initialDate,
  period,
  periods,
  confirmingDelete,
  onConfirmingDelete,
  onCancel,
  onSave,
  onDelete,
}: Props) {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  const startInput = useRef<HTMLInputElement>(null)
  const endInput = useRef<HTMLInputElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const keepButton = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(false)
  const [startDate, setStartDate] = useState(period?.startDate ?? initialDate)
  const [endDate, setEndDate] = useState(() => (period && getRecordedEndDate(period)) ?? '')
  const [error, setError] = useState<{ message: string; field?: 'start' | 'end' } | null>(null)
  const [saving, setSaving] = useState(false)
  // A length that runs past the supported calendar has no last day to show.
  const unrepresentableLength = period && !period.durationIsDefault && getRecordedEndDate(period) === null

  useEffect(() => {
    if (confirmingDelete) keepButton.current?.focus({ preventScroll: true })
    else if (wasConfirming.current) deleteButton.current?.focus({ preventScroll: true })
    wasConfirming.current = confirmingDelete
  }, [confirmingDelete])

  function changeConfirmation(confirming: boolean) {
    setError(null)
    onConfirmingDelete(confirming)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const result = resolvePeriodDates(periods, { startDate, endDate: endDate || null }, today, period)
    if ('issue' in result) {
      const field = startIssues.includes(result.issue.kind) ? 'start' : 'end'
      setError({ message: describePeriodIssue(result.issue, locale), field })
      const input = field === 'start' ? startInput : endInput
      input.current?.focus()
      return
    }
    setSaving(true)
    setError(null)
    const issue = await onSave(result.dates, period)
    setSaving(false)
    if (issue) {
      setError({ message: issue })
      requestAnimationFrame(() => saveButton.current?.focus())
    }
  }

  async function deletePeriod() {
    if (!period || saving) return
    setSaving(true)
    setError(null)
    const issue = await onDelete(period.id)
    setSaving(false)
    if (issue) {
      setError({ message: issue })
      requestAnimationFrame(() => keepButton.current?.focus({ preventScroll: true }))
    }
  }

  if (confirmingDelete && period) {
    return (
      <section className="event-panel" key="confirmation">
        <EventHeading title={text('Supprimer cette période ?', 'Delete this period?')} />
        <div className="event-content">
          <p>
            {text(
              `La période débutée le ${formatCivilDate(period.startDate, locale)} sera supprimée. Les symptômes notés ces jours-là sont conservés. Cette action est définitive.`,
              `The period starting ${formatCivilDate(period.startDate, locale)} will be deleted. Symptoms logged on those days are kept. This cannot be undone.`,
            )}
          </p>
          <EventError message={error?.message ?? null} />
        </div>
        <div className="event-footer">
          <button
            ref={keepButton}
            className="secondary-button"
            type="button"
            disabled={saving}
            onClick={() => changeConfirmation(false)}
          >
            {text('Garder la période', 'Keep period')}
          </button>
          <button className="primary-button" type="button" disabled={saving} onClick={deletePeriod}>
            {saving ? text('Suppression…', 'Deleting…') : text('Confirmer la suppression', 'Confirm deletion')}
          </button>
        </div>
      </section>
    )
  }

  const duration =
    startDate.length === 10 && endDate.length === 10 && endDate >= startDate
      ? daysBetweenCivilDates(startDate, endDate) + 1
      : null
  const storedDuration = period ? getPeriodDuration(period) : DEFAULT_PERIOD_DURATION
  const formatDays = (days: number) =>
    `${new Intl.NumberFormat(locale).format(days)} ${days === 1 ? text('jour', 'day') : text('jours', 'days')}`

  return (
    <form className="event-panel" key="form" onSubmit={submit} noValidate>
      <EventHeading
        title={period ? text('Modifier les règles', 'Edit period') : text('Noter des règles', 'Log a period')}
        cancelLabel={text('Annuler', 'Cancel')}
        disabled={saving}
        onCancel={onCancel}
      />
      <div className="event-content">
        <div className="event-field">
          <label htmlFor="event-start">{text('Premier jour', 'First day')}</label>
          <input
            id="event-start"
            name="period-start"
            ref={startInput}
            type="date"
            autoComplete="off"
            required
            max={today}
            value={startDate}
            aria-invalid={error?.field === 'start' || undefined}
            aria-describedby={error?.field === 'start' ? 'event-form-error' : undefined}
            onChange={(event) => {
              setStartDate(event.target.value)
              setError(null)
            }}
          />
        </div>
        <div className="event-field">
          <label htmlFor="event-end">{text('Dernier jour (facultatif)', 'Last day (optional)')}</label>
          <input
            id="event-end"
            name="period-end"
            ref={endInput}
            type="date"
            autoComplete="off"
            min={startDate}
            max={today}
            value={endDate}
            aria-invalid={error?.field === 'end' || undefined}
            aria-describedby={error?.field === 'end' ? 'event-form-error' : 'event-end-hint'}
            onChange={(event) => {
              setEndDate(event.target.value)
              setError(null)
            }}
          />
          <p id="event-end-hint" className="field-hint">
            {duration !== null
              ? text(`Durée : ${formatDays(duration)}.`, `Length: ${formatDays(duration)}.`)
              : unrepresentableLength
                ? text(
                    `Durée enregistrée : ${formatDays(storedDuration)}.`,
                    `Recorded length: ${formatDays(storedDuration)}.`,
                  )
                : text(
                    'Fin non indiquée : 5 jours sont supposés. Tu pourras l’ajouter plus tard.',
                    'No last day given: 5 days are assumed. You can add it later.',
                  )}
          </p>
          {endDate && (
            <button
              className="text-button event-clear"
              type="button"
              disabled={saving}
              onClick={() => {
                setEndDate('')
                setError(null)
                endInput.current?.focus()
              }}
            >
              {text('Retirer le dernier jour', 'Remove last day')}
            </button>
          )}
        </div>
        {period && (
          <button
            ref={deleteButton}
            className="secondary-button"
            type="button"
            disabled={saving}
            onClick={() => changeConfirmation(true)}
          >
            {text('Supprimer cette période', 'Delete this period')}
          </button>
        )}
        {Boolean(period?.symptoms?.length) && (
          <p className="field-hint">
            {text('Anciens symptômes :', 'Previous symptoms:')} {period?.symptoms?.join(', ')}
          </p>
        )}
        <EventError message={error?.message ?? null} />
      </div>
      <div className="event-footer">
        <button ref={saveButton} className="primary-button" type="submit" disabled={saving}>
          {saving ? text('Enregistrement…', 'Saving…') : text('Enregistrer', 'Save')}
        </button>
      </div>
    </form>
  )
}
