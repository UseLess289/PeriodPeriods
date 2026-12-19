import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { addCivilDays, buildCalendarMonth, shiftCalendarMonth } from '../../domain/dates'
import { describeCalendarDay, getObservedDates } from '../../domain/calendar/describe-calendar-day'
import type { CalendarDayDescription } from '../../domain/calendar/describe-calendar-day'
import type { CyclePhaseName, CyclePhaseRanges } from '../../domain/forecast/estimate-cycle-phases'
import { daysBetweenCivilDates, getPeriodDuration } from '../../domain/periods'
import type { CivilDate, Period } from '../../domain/periods'
import type { DayLog } from '../../domain/days'
import { calendarLegendKeys, calendarLegendLabels, describeDayInWords, getCalendarMark } from './calendar-day-text'
import type { CalendarLegendKey } from './calendar-day-text'
import { formatCivilDate, formatCivilMonth, getCalendarWeekdays, type Locale } from '../shared/format-civil-date'

/** The phase a neighbouring day blends into. Recorded days never blend: they were entered, not calculated. */
function linePhase(day: CalendarDayDescription | null): CyclePhaseName | null {
  if (!day) return null
  if (day.phase) return day.phase
  return day.periodState === 'recorded' || day.periodState === 'assumed' || day.periodState === null
    ? null
    : 'menstrual'
}

function phaseTransition(from: CyclePhaseName, to: CyclePhaseName): string {
  return `color-mix(in srgb, var(--phase-${from}) 50%, var(--phase-${to}))`
}

/** Both days around a calculated change of phase meet halfway between the two colors. */
function phaseLineBackground(
  previous: CyclePhaseName | null,
  phase: CyclePhaseName,
  next: CyclePhaseName | null,
): string {
  const color = `var(--phase-${phase})`
  const from = previous && previous !== phase ? phaseTransition(previous, phase) : color
  const to = next && next !== phase ? phaseTransition(phase, next) : color
  if (from === color && to === color) return color
  // The blend spans the whole day, unless the phase changes on both sides of it.
  const stops = from !== color && to !== color ? [from, color, to] : [from, to]
  return `linear-gradient(90deg, ${stops.join(', ')})`
}

type PeriodCalendarViewProps = {
  readonly locale?: Locale
  periods: Period[]
  dayLogs: readonly DayLog[]
  phaseRanges: CyclePhaseRanges | null
  firstDayOfWeek: 0 | 1
  today: CivilDate
  onSaveDates: (dates: CivilDate[]) => Promise<string | null>
  onSelectDay: (date: CivilDate) => void
}

type MonthSwipeGesture = {
  pointerId: number
  startX: number
  startY: number
  lastX: number
  lastTime: number
  velocityX: number
  isHorizontal: boolean
  startedOnInteractiveDay: boolean
}

function getMonthDayCount(monthStart: CivilDate): number {
  const date = new Date(`${monthStart.slice(0, 7)}-01T00:00:00.000Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.getUTCDate()
}

function getFirstSelectableDate(
  monthStart: CivilDate,
  firstDayOfWeek: 0 | 1,
  periods: Set<CivilDate>,
  today: CivilDate,
): CivilDate | null {
  const days = buildCalendarMonth(monthStart, firstDayOfWeek)
  return (
    days.find(({ date, inDisplayedMonth }) => inDisplayedMonth && date <= today && !periods.has(date))?.date ?? null
  )
}

// The app's save callback still returns these French messages.
const englishSaveErrors = new Map([
  [
    'Les dates futures ne peuvent pas être enregistrées. Aucune date n’a été ajoutée.',
    'Future dates cannot be saved. No dates were added.',
  ],
  [
    'Au moins un de ces débuts est déjà enregistré. Aucune date n’a été ajoutée; vérifie la sélection.',
    'At least one period start is already recorded. No dates were added. Check your selection.',
  ],
  [
    'L’enregistrement a échoué. Aucune date n’a été ajoutée; tes sélections sont conservées. Réessaie.',
    'Could not save. No dates were added, and your selections are still in place. Try again.',
  ],
])

export function PeriodCalendarView({
  periods,
  dayLogs,
  phaseRanges,
  firstDayOfWeek,
  today,
  onSaveDates,
  onSelectDay,
  locale = 'fr',
}: PeriodCalendarViewProps) {
  const text = (fr: string, en: string) => (locale === 'en' ? en : fr)
  const currentMonth = `${today.slice(0, 7)}-01`
  const [browsedMonth, setBrowsedMonth] = useState<CivilDate | null>(null)
  const monthStart = browsedMonth ?? currentMonth
  const [monthDirection, setMonthDirection] = useState<-1 | 1>(1)
  const [hasChangedMonth, setHasChangedMonth] = useState(false)
  const [isAdding, setIsAdding] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [selectedDates, setSelectedDates] = useState<Set<CivilDate>>(() => new Set())
  const [focusedDate, setFocusedDate] = useState<CivilDate | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedCount, setSavedCount] = useState(0)
  const dateButtons = useRef(new Map<CivilDate, HTMLButtonElement>())
  const addModeButtonRef = useRef<HTMLButtonElement>(null)
  const pendingFocusDate = useRef<CivilDate | null>(null)
  const shouldReturnFocusToAddButton = useRef(false)
  const monthSwipeGestureRef = useRef<MonthSwipeGesture | null>(null)
  const calendarTableRef = useRef<HTMLTableElement>(null)
  const swipeSettleTimerRef = useRef<number | null>(null)
  const suppressDateChoiceClickRef = useRef(false)
  const monthTitle = formatCivilMonth(monthStart, locale)
  const formattedMonthTitle = `${monthTitle[0].toLocaleUpperCase(locale)}${monthTitle.slice(1)}`
  const calendarDays = buildCalendarMonth(monthStart, firstDayOfWeek)
  const recordedStarts = new Set(periods.map(({ startDate }) => startDate))
  const displayedDays = calendarDays.filter((day) => day.inDisplayedMonth)
  const firstDisplayed = displayedDays[0].date
  const lastDisplayed = displayedDays[displayedDays.length - 1].date
  // Only periods that can touch this month, plus the last start before it to count cycle days.
  const previousStart = periods.reduce<CivilDate>(
    (latest, { startDate }) => (startDate < firstDisplayed && startDate > latest ? startDate : latest),
    '',
  )
  const nearbyPeriods = periods.filter(
    (period) =>
      period.startDate === previousStart ||
      (period.startDate <= lastDisplayed &&
        (period.startDate >= firstDisplayed ||
          daysBetweenCivilDates(period.startDate, firstDisplayed) < getPeriodDuration(period))),
  )
  const observedDates = getObservedDates(dayLogs, today)
  const dayDescriptions = calendarDays.map(({ date, inDisplayedMonth }) =>
    inDisplayedMonth ? describeCalendarDay(date, { today, periods: nearbyPeriods, observedDates, phaseRanges }) : null,
  )
  const visibleMarks = new Set<CalendarLegendKey>()
  for (const day of dayDescriptions) {
    const mark = day ? getCalendarMark(day) : null
    if (mark) visibleMarks.add(mark)
    if (day?.hasObservation) visibleMarks.add('observation')
  }
  const legendKeys = calendarLegendKeys.filter((key) => visibleMarks.has(key))
  const canFocusDate = (date: CivilDate) => !isAdding || (date <= today && !recordedStarts.has(date))
  const defaultTabStop = isAdding
    ? getFirstSelectableDate(monthStart, firstDayOfWeek, recordedStarts, today)
    : monthStart === currentMonth
      ? today
      : firstDisplayed
  const tabStopDate =
    focusedDate?.startsWith(monthStart.slice(0, 7)) && canFocusDate(focusedDate) ? focusedDate : defaultTabStop
  const orderedSelection = [...selectedDates].sort()
  const weekDays = getCalendarWeekdays(firstDayOfWeek, locale)
  const count = orderedSelection.length
  const selection = text(`${count} début${count === 1 ? '' : 's'}`, `${count} period start${count === 1 ? '' : 's'}`)
  const monthNavigation = {
    previous: text('Mois précédent', 'Previous month'),
    next: text('Mois suivant', 'Next month'),
  }
  const todayLabel = text('Aujourd’hui', 'Today')
  const addLabel = text('Ajouter plusieurs débuts', 'Add multiple period starts')
  const selectDayHint = text(
    'Ouvre ce jour pour noter des symptômes ou des règles.',
    'Open this day to log symptoms or a period.',
  )
  const saveMessage =
    savedCount === 0
      ? ''
      : text(
          `${savedCount} début${savedCount === 1 ? '' : 's'} enregistré${savedCount === 1 ? '' : 's'} sur cet appareil.`,
          `${savedCount} period start${savedCount === 1 ? '' : 's'} saved on this device.`,
        )

  useEffect(() => {
    if (!pendingFocusDate.current) return
    dateButtons.current.get(pendingFocusDate.current)?.focus()
    pendingFocusDate.current = null
  }, [focusedDate, monthStart])

  useEffect(
    () => () => {
      if (swipeSettleTimerRef.current !== null) window.clearTimeout(swipeSettleTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (isAdding || !shouldReturnFocusToAddButton.current) return
    addModeButtonRef.current?.focus()
    shouldReturnFocusToAddButton.current = false
  }, [isAdding])

  function enterAddingMode() {
    setSelectedDates(new Set())
    setSaveError(null)
    setSavedCount(0)
    const firstSelectableDate = getFirstSelectableDate(monthStart, firstDayOfWeek, recordedStarts, today)
    setFocusedDate(firstSelectableDate)
    pendingFocusDate.current = firstSelectableDate
    shouldReturnFocusToAddButton.current = false
    setIsAdding(true)
  }

  function showMonth(nextMonth: CivilDate) {
    if (nextMonth === monthStart) return
    setHasChangedMonth(true)
    setMonthDirection(nextMonth > monthStart ? 1 : -1)
    setBrowsedMonth(nextMonth === currentMonth ? null : nextMonth)
    if (isAdding) setFocusedDate(getFirstSelectableDate(nextMonth, firstDayOfWeek, recordedStarts, today))
  }

  function changeMonth(offset: number) {
    const nextMonth = shiftCalendarMonth(monthStart, offset)
    showMonth(nextMonth)
  }

  function goToToday() {
    showMonth(currentMonth)
    setBrowsedMonth(null)
  }

  function handleMonthPointerDown(event: ReactPointerEvent<HTMLTableElement>) {
    if (event.pointerType === 'mouse' || event.button !== 0 || isSaving) return

    const target = event.target instanceof Element ? event.target : null
    const startedOnInteractiveDay = Boolean(target?.closest('.calendar-date-choice, .calendar-day-action'))
    if (
      target?.closest('button, a, input, select, textarea, summary, [role="button"], [contenteditable="true"]') &&
      !startedOnInteractiveDay
    ) {
      return
    }

    if (swipeSettleTimerRef.current !== null) {
      window.clearTimeout(swipeSettleTimerRef.current)
      swipeSettleTimerRef.current = null
    }
    calendarTableRef.current?.parentElement?.getAnimations().forEach((animation) => animation.cancel())
    if (calendarTableRef.current) {
      calendarTableRef.current.classList.remove('is-dragging', 'is-settling')
      calendarTableRef.current.style.transform = ''
    }

    monthSwipeGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      velocityX: 0,
      isHorizontal: false,
      startedOnInteractiveDay,
    }
    event.stopPropagation()

    try {
      const captureTarget = event.target instanceof HTMLElement ? event.target : event.currentTarget
      captureTarget.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic pointer events and browsers without pointer capture still use the same intent checks.
    }
  }

  function handleMonthPointerMove(event: ReactPointerEvent<HTMLTableElement>) {
    const gesture = monthSwipeGestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return

    const deltaX = event.clientX - gesture.startX
    const deltaY = event.clientY - gesture.startY
    const absX = Math.abs(deltaX)
    const absY = Math.abs(deltaY)

    if (!gesture.isHorizontal) {
      if (absY >= 10 && absY > absX * 1.1) {
        monthSwipeGestureRef.current = null
        return
      }
      if (absX < 12 || absX < absY * 1.3) return
      gesture.isHorizontal = true
    }

    event.preventDefault()
    event.stopPropagation()

    const table = calendarTableRef.current
    if (table) {
      table.classList.add('is-dragging')
      table.style.transform = `translate3d(${deltaX}px, 0, 0)`
    }

    const elapsed = Math.max(1, event.timeStamp - gesture.lastTime)
    gesture.velocityX = ((event.clientX - gesture.lastX) / elapsed) * 1000
    gesture.lastX = event.clientX
    gesture.lastTime = event.timeStamp

    if (gesture.startedOnInteractiveDay) suppressDateChoiceClickRef.current = true
  }

  function finishMonthSwipe(event: ReactPointerEvent<HTMLTableElement>) {
    const gesture = monthSwipeGestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    monthSwipeGestureRef.current = null
    if (!gesture.isHorizontal) return

    event.preventDefault()
    event.stopPropagation()

    const deltaX = event.clientX - gesture.startX
    const projectedDelta = deltaX + gesture.velocityX * 0.12
    const shouldChangeMonth = Math.abs(deltaX) >= 56 || (Math.abs(deltaX) >= 12 && Math.abs(projectedDelta) >= 56)

    if (shouldChangeMonth) changeMonth(projectedDelta < 0 ? 1 : -1)
    else settleMonthSwipe()

    if (gesture.startedOnInteractiveDay) {
      suppressDateChoiceClickRef.current = true
      window.setTimeout(() => {
        suppressDateChoiceClickRef.current = false
      }, 0)
    }
  }

  function cancelMonthSwipe(event: ReactPointerEvent<HTMLTableElement>) {
    if (monthSwipeGestureRef.current?.pointerId !== event.pointerId) return
    monthSwipeGestureRef.current = null
    settleMonthSwipe()
  }

  function settleMonthSwipe() {
    const table = calendarTableRef.current
    if (!table || !table.classList.contains('is-dragging')) return

    table.classList.remove('is-dragging')
    table.classList.add('is-settling')
    table.style.transform = ''

    if (swipeSettleTimerRef.current !== null) window.clearTimeout(swipeSettleTimerRef.current)
    swipeSettleTimerRef.current = window.setTimeout(() => {
      table.classList.remove('is-settling')
      swipeSettleTimerRef.current = null
    }, 180)
  }

  function preventDateClickAfterSwipe(event: ReactMouseEvent<HTMLTableElement>) {
    if (!suppressDateChoiceClickRef.current) return
    const target = event.target instanceof Element ? event.target : null
    if (!target?.closest('.calendar-date-choice, .calendar-day-action')) return

    event.preventDefault()
    event.stopPropagation()
    suppressDateChoiceClickRef.current = false
  }

  function leaveAddingMode(saved = 0) {
    setIsAdding(false)
    setSelectedDates(new Set())
    setFocusedDate(null)
    setSaveError(null)
    setSavedCount(saved)
    shouldReturnFocusToAddButton.current = true
  }

  function toggleDate(date: CivilDate) {
    setSelectedDates((current) => {
      const next = new Set(current)
      if (next.has(date)) next.delete(date)
      else next.add(date)
      return next
    })
    setSaveError(null)
    setSavedCount(0)
  }

  async function saveSelectedDates() {
    if (orderedSelection.length === 0 || isSaving) return
    setIsSaving(true)
    setSaveError(null)
    setSavedCount(0)
    const error = await onSaveDates(orderedSelection)
    setIsSaving(false)
    if (error) {
      setSaveError(error)
      return
    }
    leaveAddingMode(count)
  }

  function focusSelectableDate(target: CivilDate, direction: -1 | 1) {
    let date = target
    for (let attempt = 0; attempt < 370; attempt += 1) {
      if (isAdding && date > today) return
      if (canFocusDate(date)) {
        pendingFocusDate.current = date
        setFocusedDate(date)
        showMonth(`${date.slice(0, 7)}-01`)
        return
      }
      date = addCivilDays(date, direction)
    }
  }

  function handleSelectionKeyDown(event: KeyboardEvent<HTMLButtonElement>, date: CivilDate) {
    let target: CivilDate | null = null
    let direction: -1 | 1 = 1
    if (event.key === 'ArrowRight') target = addCivilDays(date, 1)
    if (event.key === 'ArrowLeft') {
      target = addCivilDays(date, -1)
      direction = -1
    }
    if (event.key === 'ArrowDown') target = addCivilDays(date, 7)
    if (event.key === 'ArrowUp') {
      target = addCivilDays(date, -7)
      direction = -1
    }
    if (event.key === 'Home' || event.key === 'End') {
      const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay()
      const offset = (weekday - firstDayOfWeek + 7) % 7
      target = addCivilDays(date, event.key === 'Home' ? -offset : 6 - offset)
      if (event.key === 'Home') direction = -1
    }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      const shiftedMonth = shiftCalendarMonth(date, event.key === 'PageUp' ? -1 : 1)
      const shiftedDay = Math.min(Number(date.slice(-2)), getMonthDayCount(shiftedMonth))
      target = `${shiftedMonth.slice(0, 7)}-${shiftedDay.toString().padStart(2, '0')}`
      if (target > today && !canFocusDate(target)) {
        target = today
        direction = -1
      }
    }

    if (target) {
      event.preventDefault()
      focusSelectableDate(target, direction)
    }
  }

  return (
    <section className="calendar-section" lang={locale} aria-labelledby="calendar-month-title">
      <div className="calendar-heading">
        <button
          className="month-nav-button month-nav-previous"
          type="button"
          aria-label={monthNavigation.previous}
          onClick={() => changeMonth(-1)}
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <div className="calendar-month-summary">
          <button
            className="secondary-button today-button"
            type="button"
            disabled={monthStart === currentMonth}
            onClick={goToToday}
          >
            {todayLabel}
          </button>
          <div className="calendar-month-context">
            <p className="section-label">{text('Noté et estimé', 'Logged, estimated')}</p>
            <h2 id="calendar-month-title" aria-live="polite" aria-atomic="true">
              {formattedMonthTitle}
            </h2>
          </div>
        </div>
        <button
          className="month-nav-button month-nav-next"
          type="button"
          aria-label={monthNavigation.next}
          onClick={() => changeMonth(1)}
        >
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>

      <p id="calendar-day-hint" className="visually-hidden">
        {selectDayHint}
      </p>
      <div
        className={`calendar-month-viewport${hasChangedMonth ? (monthDirection > 0 ? ' is-entering-next' : ' is-entering-previous') : ''}`}
        key={monthStart}
      >
        <table
          ref={calendarTableRef}
          className="calendar-table"
          aria-label={text(`Calendrier pour ${monthTitle}`, `Calendar for ${monthTitle}`)}
          onPointerDown={handleMonthPointerDown}
          onPointerMove={handleMonthPointerMove}
          onPointerUp={finishMonthSwipe}
          onPointerCancel={cancelMonthSwipe}
          onClickCapture={preventDateClickAfterSwipe}
        >
          <thead>
            <tr>
              {weekDays.map(({ longName, shortName }) => (
                <th key={longName} scope="col" aria-label={longName}>
                  {shortName}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: calendarDays.length / 7 }, (_, weekIndex) => (
              <tr key={calendarDays[weekIndex * 7].date}>
                {calendarDays.slice(weekIndex * 7, weekIndex * 7 + 7).map((day, weekdayIndex) => {
                  const dayNumber = Number(day.date.slice(-2))
                  const isFuture = day.date > today
                  const isSelected = selectedDates.has(day.date)
                  const dayIndex = weekIndex * 7 + weekdayIndex
                  const description = dayDescriptions[dayIndex]
                  const mark = description && getCalendarMark(description)
                  const previous = dayDescriptions[dayIndex - 1] ?? null
                  const next = dayDescriptions[dayIndex + 1] ?? null
                  const isBand = mark === 'recorded' || mark === 'estimated'
                  const phaseLine = description?.phase
                    ? {
                        phase: description.phase,
                        background: phaseLineBackground(linePhase(previous), description.phase, linePhase(next)),
                      }
                    : null
                  const descriptionParts = description ? describeDayInWords(description, locale) : []
                  const descriptionId = descriptionParts.length > 0 ? `day-description-${day.date}` : undefined
                  const unavailableReason = recordedStarts.has(day.date)
                    ? text('début déjà enregistré, non sélectionnable', 'period start already recorded, unavailable')
                    : isFuture
                      ? text('date future, non sélectionnable', 'future date, unavailable')
                      : ''
                  const dateLabel = day.inDisplayedMonth ? formatCivilDate(day.date, locale) : ''

                  return (
                    <td
                      key={day.date}
                      className={[
                        day.inDisplayedMonth ? '' : 'is-outside-month',
                        day.date === today ? 'is-today' : '',
                        mark === 'recorded' || mark === 'estimated' || mark === 'possible' ? `is-period-${mark}` : '',
                        isBand && !(previous && getCalendarMark(previous) === mark) ? 'is-band-start' : '',
                        isBand && !(next && getCalendarMark(next) === mark) ? 'is-band-end' : '',
                        mark === 'recorded' && isFuture ? 'is-future-start' : '',
                        description?.isOvulationCenter ? 'is-ovulation-center' : '',
                        isAdding && isSelected ? 'is-selected-for-addition' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-hidden={day.inDisplayedMonth ? undefined : 'true'}
                    >
                      {day.inDisplayedMonth &&
                        (isAdding ? (
                          <button
                            className="calendar-date-choice"
                            ref={(element) => {
                              if (element) dateButtons.current.set(day.date, element)
                              else dateButtons.current.delete(day.date)
                            }}
                            type="button"
                            aria-label={`${dateLabel}${isSelected ? text(', sélectionnée', ', selected') : ''}${unavailableReason ? `, ${unavailableReason}` : ''}`}
                            aria-pressed={isSelected}
                            disabled={Boolean(unavailableReason)}
                            tabIndex={tabStopDate === day.date ? 0 : -1}
                            aria-current={day.date === today ? 'date' : undefined}
                            aria-describedby={descriptionId}
                            onClick={() => toggleDate(day.date)}
                            onKeyDown={(event) => handleSelectionKeyDown(event, day.date)}
                          >
                            <span className="calendar-day-number">{dayNumber}</span>
                            <span className="calendar-selection-check" aria-hidden="true">
                              {isSelected ? '✓' : ''}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="calendar-day-action"
                            ref={(element) => {
                              if (element) dateButtons.current.set(day.date, element)
                              else dateButtons.current.delete(day.date)
                            }}
                            aria-label={
                              description.period
                                ? text(
                                    `${dateLabel}, règles débutées le ${formatCivilDate(description.period.startDate, locale)}`,
                                    `${dateLabel}, period started on ${formatCivilDate(description.period.startDate, locale)}`,
                                  )
                                : dateLabel
                            }
                            aria-describedby={
                              [descriptionId, isFuture ? undefined : 'calendar-day-hint'].filter(Boolean).join(' ') ||
                              undefined
                            }
                            tabIndex={tabStopDate === day.date ? 0 : -1}
                            onKeyDown={(event) => handleSelectionKeyDown(event, day.date)}
                            onClick={(event) => {
                              event.currentTarget.focus({ preventScroll: true })
                              setFocusedDate(day.date)
                              onSelectDay(day.date)
                            }}
                          >
                            <time dateTime={day.date} aria-current={day.date === today ? 'date' : undefined}>
                              <span className="calendar-day-number">{dayNumber}</span>
                              <span className="calendar-markers" aria-hidden="true">
                                {description.hasObservation && <span className="observation-mark" />}
                              </span>
                            </time>
                          </button>
                        ))}
                      {phaseLine && (
                        <span
                          className={`calendar-phase-line calendar-phase-line-${phaseLine.phase}`}
                          style={{ background: phaseLine.background }}
                          aria-hidden="true"
                        />
                      )}
                      {descriptionId && (
                        <span id={descriptionId} className="visually-hidden">
                          {descriptionParts.join('. ')}
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {saveError && (
        <p className="field-error calendar-save-error" role="alert">
          {locale === 'en' ? (englishSaveErrors.get(saveError) ?? saveError) : saveError}
        </p>
      )}
      <p className="form-feedback form-feedback-success" role="status" aria-live="polite" aria-atomic="true">
        {saveMessage}
      </p>

      {legendKeys.length > 0 && (
        <ul className="calendar-legend" aria-label={text('Légende du calendrier', 'Calendar legend')}>
          {legendKeys.map((key) => (
            <li key={key}>
              <span className={`calendar-legend-mark calendar-legend-${key}`} aria-hidden="true" />
              {calendarLegendLabels[key][locale]}
            </li>
          ))}
        </ul>
      )}

      {!periods.some(({ startDate }) => startDate.startsWith(monthStart.slice(0, 7))) && !isAdding && (
        <div className="calendar-empty-note">
          <p>{text('Aucune date de début enregistrée pour ce mois.', 'No period starts recorded for this month.')}</p>
        </div>
      )}

      {!isAdding ? (
        <div className="calendar-add-action">
          <button className="secondary-button" ref={addModeButtonRef} type="button" onClick={enterAddingMode}>
            {addLabel}
          </button>
        </div>
      ) : (
        <div className="calendar-selection-panel" aria-labelledby="calendar-selection-title">
          <div>
            <h3 id="calendar-selection-title">{addLabel}</h3>
            <p>
              {text(
                'Choisis chaque date séparément; aucune plage continue ne sera sélectionnée.',
                'Choose each date separately; this does not select a continuous range.',
              )}
            </p>
            <p className="field-hint">
              {text(
                'Les dates futures et les débuts déjà enregistrés sont désactivés.',
                'Future dates and already recorded period starts are unavailable.',
              )}
            </p>
            <p className="selection-count" aria-live="polite" aria-atomic="true">
              {text(`${selection} sélectionné${count === 1 ? '' : 's'}`, `${selection} selected`)}
            </p>
          </div>
          <div className="calendar-selection-actions">
            <button className="secondary-button" type="button" disabled={isSaving} onClick={() => leaveAddingMode()}>
              {text('Annuler', 'Cancel')}
            </button>
            <button
              className="primary-button"
              type="button"
              disabled={orderedSelection.length === 0 || isSaving}
              onClick={saveSelectedDates}
            >
              {isSaving ? text('Enregistrement…', 'Saving…') : text(`Enregistrer ${selection}`, `Save ${selection}`)}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
