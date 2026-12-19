import 'fake-indexeddb/auto'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPeriodDataStore } from './data/period-data-store'
import type { PeriodDataStore } from './data/period-data-store'
import App from './App'

describe('PeriodPeriods app', () => {
  let store: PeriodDataStore

  beforeEach(() => {
    store = createPeriodDataStore(`periodperiods-app-${crypto.randomUUID()}`)
    window.history.replaceState(null, '', '/')
    window.localStorage.removeItem('periodperiods-theme')
    window.localStorage.removeItem('periodperiods-locale')
    window.localStorage.removeItem('periodperiods-backup-reminder')
    window.localStorage.removeItem('periodperiods-next-backup-reminder')
    document.documentElement.dataset.theme = 'light'
  })

  afterEach(() => {
    store.close()
  })

  it('shows the Add button instead of the inline form and the three main destinations', async () => {
    render(<App store={store} today="2025-03-20" />)

    expect(await screen.findByRole('button', { name: 'Ajouter un événement' })).toBeInTheDocument()
    expect(screen.getByText('PeriodPeriods')).toBeInTheDocument()
    expect(document.querySelector('.brand-mark, .brand-kicker')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Suivi des règles et du cycle' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Enregistrer un début de règles' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accueil' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('table', { name: 'Calendrier pour mars 2025' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Statistiques' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réglages' })).toBeInTheDocument()
    expect(screen.getByText(/plusieurs dates seront nécessaires/i)).toBeInTheDocument()
  })

  it('retries when the local data cannot be loaded', async () => {
    const originalGetPeriods = store.getPeriods.bind(store)
    const getPeriods = vi.spyOn(store, 'getPeriods').mockRejectedValueOnce(new Error('IndexedDB unavailable'))
    getPeriods.mockImplementation(originalGetPeriods)
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    expect(await screen.findByRole('alert')).toHaveTextContent(/impossible de charger/i)
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByRole('button', { name: 'Ajouter un événement' })).toBeInTheDocument()
    await waitFor(() => expect(getPeriods).toHaveBeenCalledTimes(2))
  })

  it('shows recorded start dates in the current month with the saved week start', async () => {
    await store.addPeriod({ startDate: '2025-03-12' })
    await store.addPeriod({ startDate: '2025-03-25' })
    await store.saveSettings({ forecastMethod: 'median-6', firstDayOfWeek: 0 })
    render(<App store={store} today="2025-03-20" />)

    const calendar = await screen.findByRole('table', { name: 'Calendrier pour mars 2025' })
    expect(
      within(calendar).getByRole('button', {
        name: '12 mars 2025, règles débutées le 12 mars 2025',
      }),
    ).toBeInTheDocument()
    expect(
      within(calendar).getByRole('button', { name: /^25 mars 2025, règles débutées/ }),
    ).toHaveAccessibleDescription(/Début enregistré pour une date à venir/)
    expect(within(calendar).getAllByRole('columnheader')[0]).toHaveAccessibleName('dimanche')
  })

  it('moves between months and offers a route back to period entry when empty', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    await screen.findByRole('button', { name: 'Ajouter un événement' })
    expect(screen.getByRole('table', { name: 'Calendrier pour mars 2025' })).toBeInTheDocument()
    expect(screen.getByText(/aucune date de début enregistrée pour ce mois/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mois précédent' }))
    expect(screen.getByRole('table', { name: 'Calendrier pour février 2025' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Mois suivant' }))
    expect(screen.getByRole('table', { name: 'Calendrier pour mars 2025' })).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: 'Ajouter plusieurs débuts' }))
    expect(screen.getByRole('heading', { name: 'Ajouter plusieurs débuts' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Accueil' })).toHaveAttribute('aria-current', 'page')
  })

  it('selects several distinct calendar dates and saves them as one batch', async () => {
    await store.addPeriod({ startDate: '2025-03-12' })
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    await user.click(await screen.findByRole('button', { name: 'Ajouter plusieurs débuts' }))

    const calendar = screen.getByRole('table', { name: 'Calendrier pour mars 2025' })
    expect(within(calendar).getByRole('button', { name: /12 mars 2025, début déjà enregistré/i })).toBeDisabled()
    expect(
      within(calendar).getByRole('button', { name: '21 mars 2025, date future, non sélectionnable' }),
    ).toBeDisabled()
    expect(within(calendar).getByRole('button', { name: '1 mars 2025' })).toHaveFocus()

    await user.click(within(calendar).getByRole('button', { name: '13 mars 2025' }))
    await user.click(within(calendar).getByRole('button', { name: '16 mars 2025' }))
    expect(screen.getByRole('button', { name: 'Enregistrer 2 débuts' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Enregistrer 2 débuts' }))

    expect(await screen.findByText('2 débuts enregistrés sur cet appareil.')).toHaveAttribute('role', 'status')
    await expect(store.getPeriods()).resolves.toMatchObject([
      { startDate: '2025-03-12' },
      { startDate: '2025-03-13' },
      { startDate: '2025-03-16' },
    ])

    expect(
      within(calendar).getByRole('button', {
        name: '16 mars 2025, règles débutées le 16 mars 2025',
      }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Dernier début enregistré' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ouvrir le calendrier' })).not.toBeInTheDocument()
  })

  it('shows the median and its uncertainty after three intervals and marks the estimate in the calendar', async () => {
    for (const startDate of ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26']) {
      await store.addPeriod({ startDate })
    }
    await store.addPeriod({ startDate: '2025-04-01' })
    await store.saveSettings({ forecastMethod: 'weighted', firstDayOfWeek: 1 })
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-26" />)

    expect(await screen.findByRole('heading', { name: 'Prochain début estimé' })).toBeInTheDocument()
    expect(screen.getByText('23 avril')).toHaveAttribute('datetime', '2025-04-23')
    expect(screen.getByText(/aucune variation observée.*la date reste incertaine/i)).toBeInTheDocument()
    expect(screen.queryByText('± 0 j')).not.toBeInTheDocument()
    expect(screen.queryByText(/ni une certitude|méthode contraceptive/i)).not.toBeInTheDocument()

    await user.click(screen.getByText('Comprendre l’estimation'))
    expect(
      screen.getByText(/trois à cinq intervalles, la médiane utilise tous les intervalles disponibles/i),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mois suivant' }))
    const calendar = screen.getByRole('table', { name: 'Calendrier pour avril 2025' })
    expect(within(calendar).getByRole('button', { name: '23 avril 2025' })).toHaveAccessibleDescription(
      /Règles estimées/,
    )
  })

  it('explains why an estimate is not available with fewer than three intervals', async () => {
    for (const startDate of ['2025-01-01', '2025-01-29', '2025-02-26']) {
      await store.addPeriod({ startDate })
    }
    render(<App store={store} today="2025-03-01" />)

    expect(await screen.findByRole('heading', { name: 'Pas encore assez de dates.' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Prochain début estimé' })).not.toBeInTheDocument()
    expect(screen.getByText(/après trois intervalles/i)).toBeInTheDocument()
  })

  it('shows the empty history state when fewer than two past starts are available', async () => {
    await store.addPeriod({ startDate: '2025-03-12' })
    render(<App store={store} today="2025-03-20" />)

    expect(await screen.findByRole('heading', { name: 'Historique des intervalles' })).toBeInTheDocument()
    expect(screen.getByText(/une autre date passée est nécessaire/i)).toBeInTheDocument()
  })

  it('explains an empty past history when only future starts are recorded', async () => {
    await store.addPeriod({ startDate: '2025-03-21' })
    render(<App store={store} today="2025-03-20" />)

    expect(await screen.findByText(/enregistre deux débuts passés/i)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Intervalles entre les débuts enregistrés' })).not.toBeInTheDocument()
    const futureStarts = screen.getByRole('list', { name: 'Dates enregistrées à venir' })
    expect(within(futureStarts).getByText('21 mars 2025')).toHaveAttribute('datetime', '2025-03-21')
    expect(screen.queryByRole('heading', { name: 'Prochain début estimé' })).not.toBeInTheDocument()
  })

  it('shows observed intervals newest first and separates future recorded dates', async () => {
    for (const startDate of ['2025-03-27', '2025-01-29', '2025-04-24', '2025-02-26', '2025-01-01']) {
      await store.addPeriod({ startDate })
    }
    render(<App store={store} today="2025-03-27" />)

    const intervals = await screen.findByRole('list', { name: 'Intervalles entre les débuts enregistrés' })
    const rows = within(intervals).getAllByRole('listitem')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveTextContent('26 février 2025 au 27 mars 2025')
    expect(rows[0]).toHaveTextContent('29 jours')
    expect(rows[2]).toHaveTextContent('1 janvier 2025 au 29 janvier 2025')
    expect(rows[2]).toHaveTextContent('28 jours')
    expect(screen.getByText(/3 intervalles observés/i)).toBeInTheDocument()
    expect(screen.getByText(/de 28 à 29 jours/i)).toBeInTheDocument()
    expect(screen.getByText(/jours entre deux débuts successifs, pas la durée des règles/i)).toBeInTheDocument()

    const futureStarts = screen.getByRole('list', { name: 'Dates enregistrées à venir' })
    expect(within(futureStarts).getByText('24 avril 2025')).toHaveAttribute('datetime', '2025-04-24')
    expect(within(futureStarts).getByText(/ne contribue pas aux intervalles/i)).toBeInTheDocument()
  })

  it('explains the existing estimate rules in a keyboard-operable disclosure', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    const explanation = await screen.findByText('Comprendre l’estimation')
    expect(screen.getByRole('table', { name: 'Calendrier pour mars 2025' })).toAppearBefore(explanation)
    expect(screen.getByRole('heading', { name: 'Historique des intervalles' })).toAppearBefore(explanation)
    expect(explanation.closest('details')).not.toHaveAttribute('open')
    await user.click(explanation)

    expect(explanation.closest('details')).toHaveAttribute('open')
    expect(screen.getByText(/moins de trois intervalles, aucune estimation/i)).toBeInTheDocument()
    expect(screen.getByText(/trois à cinq intervalles, la médiane utilise tous les intervalles/i)).toBeInTheDocument()
    expect(screen.getByText(/à partir de six, elle utilise les six plus récents/i)).toBeInTheDocument()
    expect(screen.getByText(/valeur centrale après classement/i)).toBeInTheDocument()
    expect(screen.getByText(/médiane arrondie est ajoutée au dernier début passé pris en compte/i)).toBeInTheDocument()
    expect(screen.getByText(/durées minimale et maximale au dernier début passé/i)).toBeInTheDocument()
  })

  it('shows the six-cycle uncertainty and marks its bounds separately from the median', async () => {
    for (const startDate of [
      '2025-01-01',
      '2025-03-02',
      '2025-03-30',
      '2025-04-27',
      '2025-05-26',
      '2025-06-25',
      '2025-07-26',
      '2025-08-27',
    ]) {
      await store.addPeriod({ startDate })
    }
    const user = userEvent.setup()
    render(<App store={store} today="2025-08-27" />)

    expect(await screen.findByText('26 septembre')).toHaveAttribute('datetime', '2025-09-26')
    expect(screen.getByText('± 2 j')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mois suivant' }))
    const calendar = screen.getByRole('table', { name: 'Calendrier pour septembre 2025' })
    expect(within(calendar).getByRole('button', { name: '24 septembre 2025' })).toHaveAccessibleDescription(
      /plus tôt que prévu/,
    )
    expect(within(calendar).getByRole('button', { name: '26 septembre 2025' })).toHaveAccessibleDescription(
      /Règles estimées/,
    )
  })

  it('keeps a passed estimate visible without shifting it forward', async () => {
    for (const startDate of ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26']) {
      await store.addPeriod({ startDate })
    }
    render(<App store={store} today="2025-04-25" />)

    expect(await screen.findByText('23 avril')).toHaveAttribute('datetime', '2025-04-23')
    expect(screen.getByText('Estimation passée')).toBeInTheDocument()
    expect(screen.getByText(/la date reste incertaine/i)).toBeInTheDocument()
  })

  it('changes destination with the keyboard and moves focus to its heading', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    const addButton = await screen.findByRole('button', { name: 'Ajouter un événement' })
    const navigation = screen.getByRole('navigation', { name: 'Navigation principale' })
    const statsButton = within(navigation).getByRole('button', { name: 'Statistiques' })

    await user.tab()
    expect(screen.getByRole('link', { name: 'Aller au contenu' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Mois précédent' })).toHaveFocus()
    expect(addButton).toBeInTheDocument()
    await user.click(statsButton)

    const statsHeading = screen.getByRole('heading', { name: 'Statistiques' })
    expect(statsHeading).toHaveFocus()
    expect(statsButton).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Durée des cycles' })).toBeInTheDocument()
  })

  it('shows the settings destination as current when selected', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    await screen.findByRole('button', { name: 'Ajouter un événement' })
    const navigation = screen.getByRole('navigation', { name: 'Navigation principale' })
    const settingsButton = within(navigation).getByRole('button', { name: 'Réglages' })
    await user.click(settingsButton)

    expect(settingsButton).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'Réglages' })).toHaveFocus()
    expect(await screen.findByRole('heading', { name: 'Sauvegarde locale' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Télécharger la sauvegarde' })).toBeInTheDocument()
    expect(screen.getByLabelText('Fichier de sauvegarde JSON')).toBeInTheDocument()
  })

  it('offers System, Light, and Dark appearance preferences and remembers the choice', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    await user.click(screen.getByRole('button', { name: 'Réglages' }))
    const preferences = await screen.findByRole('region', { name: 'Préférences' })
    const appearance = within(preferences).getByRole('combobox', { name: 'Apparence' })
    expect(appearance).toHaveValue('system')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    await user.selectOptions(appearance, 'dark')

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(localStorage.getItem('periodperiods-theme')).toBe('dark')

    await user.selectOptions(appearance, 'light')
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(localStorage.getItem('periodperiods-theme')).toBe('light')

    await user.selectOptions(appearance, 'system')
    expect(localStorage.getItem('periodperiods-theme')).toBe('system')
  })

  it('preserves a previously saved explicit theme instead of switching it to System', async () => {
    window.localStorage.setItem('periodperiods-theme', 'dark')
    render(<App store={store} today="2025-03-20" />)

    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    await userEvent.click(await screen.findByRole('button', { name: 'Réglages' }))
    expect(await screen.findByRole('combobox', { name: 'Apparence' })).toHaveValue('dark')
  })

  it('remembers the language and applies it throughout Settings', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    await user.click(screen.getByRole('button', { name: 'Réglages' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Langue' }), 'en')

    expect(document.documentElement).toHaveAttribute('lang', 'en')
    expect(localStorage.getItem('periodperiods-locale')).toBe('en')
    expect(screen.getByRole('heading', { name: 'Local backup' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Appearance' })).toBeInTheDocument()
  })

  it('shows an in-app backup reminder one month after opting in and resets it after export', async () => {
    await store.addPeriod({ startDate: '2025-01-01' })
    const user = userEvent.setup()
    const { rerender } = render(<App store={store} today="2025-01-31" />)

    await user.click(await screen.findByRole('button', { name: 'Réglages' }))
    const reminder = await screen.findByRole('combobox', { name: 'Rappel de sauvegarde' })
    await user.selectOptions(reminder, 'monthly')

    expect(localStorage.getItem('periodperiods-backup-reminder')).toBe('monthly')
    expect(localStorage.getItem('periodperiods-next-backup-reminder')).toBe('2025-02-28')
    await user.click(screen.getByRole('button', { name: 'Accueil' }))
    expect(screen.queryByRole('region', { name: /c’est le moment de sauvegarder/i })).not.toBeInTheDocument()

    rerender(<App store={store} today="2025-02-28" />)
    const backupReminder = await screen.findByRole('region', { name: /c’est le moment de sauvegarder/i })
    expect(within(backupReminder).getByText(/c’est le moment de sauvegarder/i)).toBeInTheDocument()

    await user.click(within(backupReminder).getByRole('button', { name: 'Ouvrir les réglages de sauvegarde' }))
    expect(await screen.findByRole('heading', { name: 'Sauvegarde locale' })).toBeInTheDocument()

    const createObjectURL = vi.fn(() => 'blob:backup')
    const clickDownload = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL: vi.fn() })
    await user.click(screen.getByRole('button', { name: 'Télécharger la sauvegarde' }))
    await waitFor(() => expect(localStorage.getItem('periodperiods-next-backup-reminder')).toBe('2025-03-28'))
    expect(clickDownload).toHaveBeenCalledOnce()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rappel de sauvegarde' }), 'off')
    expect(localStorage.getItem('periodperiods-backup-reminder')).toBe('off')
    expect(localStorage.getItem('periodperiods-next-backup-reminder')).toBeNull()
    clickDownload.mockRestore()
    vi.unstubAllGlobals()
  })

  it('logs a symptom outside any period from the calendar and finds it again', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)

    await user.click(await screen.findByRole('button', { name: '14 mars 2025' }))
    expect(screen.getByLabelText('Jour')).toHaveValue('2025-03-14')
    expect(screen.queryByRole('button', { name: /Dernier jour/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Noter des symptômes' }))
    expect(screen.queryByRole('group', { name: 'Flux' })).not.toBeInTheDocument()
    const fatigue = screen.getByRole('group', { name: 'Fatigue' })
    expect(within(fatigue).getByRole('radio', { name: 'Pas noté' })).toBeChecked()
    await user.click(within(fatigue).getByRole('radio', { name: 'Moyen' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '14 mars 2025' })).toHaveAccessibleDescription(/notés/),
    )
    await expect(store.getDayLogs()).resolves.toEqual([{ date: '2025-03-14', fatigueIntensity: 2 }])
    await expect(store.getPeriods()).resolves.toEqual([])
  })

  it('saves the current day before moving to another and stays there when saving fails', async () => {
    await store.saveDayLog({ date: '2025-03-19', headache: true })
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)
    await user.click(await screen.findByRole('button', { name: 'Ajouter un événement' }))
    await user.click(screen.getByRole('button', { name: 'Noter des symptômes' }))
    const fatigue = () => within(screen.getByRole('group', { name: 'Fatigue' }))
    await user.click(fatigue().getByRole('radio', { name: 'Fort' }))

    const save = vi.spyOn(store, 'saveDayLog').mockRejectedValueOnce(new Error('full'))
    fireEvent.change(screen.getByLabelText('Jour'), { target: { value: '2025-03-19' } })
    expect(await screen.findByText(/L’enregistrement a échoué/)).toBeInTheDocument()
    expect(screen.getByLabelText('Jour')).toHaveValue('2025-03-20')
    expect(fatigue().getByRole('radio', { name: 'Fort' })).toBeChecked()

    fireEvent.change(screen.getByLabelText('Jour'), { target: { value: '2025-03-19' } })
    expect(await screen.findByText('Ancien suivi : présents')).toBeInTheDocument()
    expect(fatigue().getByRole('radio', { name: 'Pas noté' })).toBeChecked()
    expect(save).toHaveBeenCalledTimes(2)
    await expect(store.getDayLogs()).resolves.toContainEqual({ date: '2025-03-20', fatigueIntensity: 3 })
  })

  it('starts and ends a period from the day it happened', async () => {
    const user = userEvent.setup()
    render(<App store={store} today="2025-03-20" />)
    await user.click(await screen.findByRole('button', { name: '10 mars 2025' }))
    await user.click(screen.getByRole('button', { name: 'Mes règles ont commencé ce jour' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await user.click(await screen.findByRole('button', { name: '13 mars 2025, règles débutées le 10 mars 2025' }))
    await user.click(screen.getByRole('button', { name: /Dernier jour des règles/ }))

    expect(await screen.findByRole('button', { name: '14 mars 2025' })).toBeInTheDocument()
    const [period] = await store.getPeriods()
    expect(period).toMatchObject({ startDate: '2025-03-10', durationDays: 4 })
    expect(period).not.toHaveProperty('durationIsDefault')
  })
})
