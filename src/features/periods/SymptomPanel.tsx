import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { DayLog } from '../../domain/days'
import { findPeriodOnDate } from '../../domain/periods/period-dates'
import type { CivilDate, DailyIntensity, Intensity, Period } from '../../domain/periods'
import { FLOW_INTENSITIES } from '../../domain/periods'
import type { Locale } from '../shared/format-civil-date'
import { EventError, EventHeading } from './EventDialog'

type Props = {
  readonly locale: Locale
  readonly today: CivilDate
  readonly initialDate: CivilDate
  readonly periods: readonly Period[]
  readonly dayLogs: readonly DayLog[]
  readonly onCancel: () => void
  /** Returns a message when the day could not be saved. */
  readonly onSave: (log: DayLog) => Promise<string | null>
  readonly onSaved: () => void
}

const levels: readonly { value: Intensity | undefined; fr: string; en: string }[] = [
  { value: undefined, fr: 'Pas noté', en: 'Not logged' },
  { value: 1, fr: 'Léger', en: 'Mild' },
  { value: 2, fr: 'Moyen', en: 'Medium' },
  { value: 3, fr: 'Fort', en: 'Strong' },
]

export function SymptomPanel({ locale, today, initialDate, periods, dayLogs, onCancel, onSave, onSaved }: Props) {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  const findLog = (date: CivilDate): DayLog => dayLogs.find((log) => log.date === date) ?? { date }
  const dateInput = useRef<HTMLInputElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState(() => findLog(initialDate))
  const [edited, setEdited] = useState(false)
  const [enteredDate, setEnteredDate] = useState(initialDate)
  const latestDate = useRef(initialDate)
  const savingRef = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ message: string; onDate?: boolean } | null>(null)
  const showFlow =
    draft.flow !== undefined || draft.flowIntensity !== undefined || findPeriodOnDate(periods, draft.date) !== undefined

  const metrics: { key: DailyIntensity; label: string; value?: Intensity; previous?: string }[] = [
    ...(showFlow
      ? [
          {
            key: 'flowIntensity' as const,
            label: text('Flux', 'Flow'),
            value: draft.flowIntensity ?? (draft.flow ? FLOW_INTENSITIES[draft.flow] : undefined),
          },
        ]
      : []),
    {
      key: 'headacheIntensity',
      label: text('Maux de tête', 'Headache'),
      value: draft.headacheIntensity,
      previous:
        draft.headache === undefined
          ? undefined
          : draft.headache
            ? text('Ancien suivi : présents', 'Previous log: present')
            : text('Ancien suivi : absents', 'Previous log: absent'),
    },
    { key: 'crampsIntensity', label: text('Crampes', 'Cramps'), value: draft.crampsIntensity },
    { key: 'fatigueIntensity', label: text('Fatigue', 'Fatigue'), value: draft.fatigueIntensity },
  ]

  const isUsable = (date: string) => date.length === 10 && date <= today

  async function save(): Promise<boolean> {
    savingRef.current = true
    setSaving(true)
    setError(null)
    const issue = await onSave(draft)
    savingRef.current = false
    setSaving(false)
    if (issue) setError({ message: issue })
    return issue === null
  }

  async function changeDate(value: string) {
    setEnteredDate(value)
    latestDate.current = value
    setError(null)
    if (savingRef.current || !isUsable(value) || value === draft.date) return
    if (edited && !(await save())) {
      latestDate.current = draft.date
      setEnteredDate(draft.date)
      return
    }
    setEdited(false)
    // The date may have changed again while the previous day was being saved.
    const target = latestDate.current
    if (isUsable(target) && target !== draft.date) setDraft(findLog(target))
  }

  function rate(key: DailyIntensity, value: Intensity | undefined) {
    setEdited(true)
    setError(null)
    setDraft((current) => {
      const next = { ...current, [key]: value }
      if (key === 'flowIntensity') delete next.flow
      if (key === 'headacheIntensity') delete next.headache
      return next
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    if (!isUsable(enteredDate)) {
      setError({
        message: enteredDate
          ? text('Choisis une date qui ne dépasse pas aujourd’hui.', 'Choose today or an earlier date.')
          : text('Choisis un jour.', 'Choose a day.'),
        onDate: true,
      })
      dateInput.current?.focus()
      return
    }
    if (!edited) onCancel()
    else if (await save()) onSaved()
    else requestAnimationFrame(() => saveButton.current?.focus())
  }

  return (
    <form className="event-panel" onSubmit={submit} noValidate>
      <EventHeading
        title={text('Noter des symptômes', 'Log symptoms')}
        cancelLabel={text('Annuler', 'Cancel')}
        disabled={saving}
        onCancel={onCancel}
      />
      <div className="event-content">
        <div className="event-field">
          <label htmlFor="event-day">{text('Jour', 'Day')}</label>
          <input
            id="event-day"
            name="symptom-day"
            ref={dateInput}
            type="date"
            autoComplete="off"
            required
            max={today}
            value={enteredDate}
            aria-invalid={error?.onDate || undefined}
            aria-describedby={error?.onDate ? 'event-form-error' : undefined}
            onChange={(event) => void changeDate(event.target.value)}
          />
        </div>
        {isUsable(enteredDate) &&
          metrics.map(({ key, label, value, previous }) => (
            <fieldset className="event-rating" key={`${draft.date}-${key}`} disabled={saving}>
              <legend>{label}</legend>
              <div className="event-rating-options">
                {levels.map((level) => (
                  <label key={level.value ?? 0}>
                    <input
                      type="radio"
                      name={key}
                      checked={value === level.value && (level.value !== undefined || previous === undefined)}
                      onChange={() => rate(key, level.value)}
                    />
                    <span>{level[locale]}</span>
                  </label>
                ))}
              </div>
              {previous && <p className="field-hint">{previous}</p>}
            </fieldset>
          ))}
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
