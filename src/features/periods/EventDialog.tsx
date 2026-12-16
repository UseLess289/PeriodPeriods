import { useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import type { Locale } from '../shared/format-civil-date'

type EventDialogProps = {
  readonly open: boolean
  /** Names the current screen; its title takes focus whenever this changes. */
  readonly screen: string | undefined
  readonly locale: Locale
  /** Dismisses the dialog, or steps back when the current screen has somewhere to go back to. */
  readonly onDismiss: () => void
  readonly children: ReactNode
}

/** The single modal surface. Its screens change inside it, so closing always returns focus to the opener. */
export function EventDialog({ open, screen, locale, onDismiss, children }: EventDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open) {
      if (!element.open) element.showModal()
      element.querySelector<HTMLElement>('#event-dialog-title')?.focus({ preventScroll: true })
    }
    if (!open && element.open) element.close()
  }, [open, screen])

  function keepFocusInDialog(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab' || !dialog.current) return
    const focusable = Array.from(
      dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'),
    ).filter(
      (element) =>
        element.getClientRects().length > 0 &&
        // Only the checked radio of a group is a tab stop.
        !(
          element instanceof HTMLInputElement &&
          element.type === 'radio' &&
          !element.checked &&
          groupHasChoice(element)
        ),
    )
    const first = focusable[0]
    const last = focusable.at(-1)
    const active = document.activeElement as HTMLElement
    if (!first || !last) return
    if (event.shiftKey && (active === first || !focusable.includes(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || !dialog.current.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <dialog
      ref={dialog}
      lang={locale}
      className="event-dialog"
      aria-labelledby="event-dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onDismiss()
      }}
      onKeyDown={keepFocusInDialog}
    >
      {open && children}
    </dialog>
  )
}

function groupHasChoice(radio: HTMLInputElement): boolean {
  return Array.from(radio.form?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []).some(
    ({ name, checked }) => name === radio.name && checked,
  )
}

type EventHeadingProps = {
  readonly title: string
  readonly cancelLabel?: string
  readonly disabled?: boolean
  readonly onCancel?: () => void
}

export function EventHeading({ title, cancelLabel, disabled, onCancel }: EventHeadingProps) {
  return (
    <div className="event-heading">
      <h2 id="event-dialog-title" tabIndex={-1}>
        {title}
      </h2>
      {onCancel && (
        <button className="text-button" type="button" disabled={disabled} onClick={onCancel}>
          {cancelLabel}
        </button>
      )}
    </div>
  )
}

export function EventError({ message }: { readonly message: string | null }) {
  return (
    <p id="event-form-error" role="alert" className={message ? 'field-error' : 'visually-hidden'}>
      {message ?? ''}
    </p>
  )
}
