import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { openPeriodForm } from './record-start'

test('note des règles puis le flux et un symptôme sur le jour touché', async ({ page }) => {
  await page.clock.install({ time: new Date('2025-03-20T12:00:00.000Z') })
  await page.goto('/')
  const dialog = await openPeriodForm(page, '2025-03-12')
  await expect(dialog.getByText(/5 jours sont supposés/)).toBeVisible()
  await dialog.getByLabel('Dernier jour').fill('2025-03-15')
  await expect(dialog.getByText('Durée : 4 jours.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog).toBeHidden()

  const dayFour = page.getByRole('button', { name: '15 mars 2025, règles débutées le 12 mars 2025' })
  await dayFour.click()
  await expect(dialog.getByLabel('Jour', { exact: true })).toHaveValue('2025-03-15')
  await dialog.getByRole('button', { name: 'Noter des symptômes' }).click()
  await expect(dialog.getByLabel('Jour', { exact: true })).toHaveValue('2025-03-15')
  await dialog.getByRole('group', { name: 'Flux' }).getByRole('radio', { name: 'Fort' }).check()
  await dialog.getByRole('group', { name: 'Crampes' }).getByRole('radio', { name: 'Léger' }).check()
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog).toBeHidden()
  await expect(dayFour).toBeFocused()
  await expect(dayFour).toHaveAccessibleDescription(/Symptômes ou flux notés/)

  // Moving the start leaves the observation on its own date.
  await dayFour.click()
  await dialog.getByRole('button', { name: /Modifier ces règles/ }).click()
  await dialog.getByLabel('Premier jour').fill('2025-03-13')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByRole('button', { name: '15 mars 2025, règles débutées le 13 mars 2025' }).click()
  await dialog.getByRole('button', { name: 'Noter des symptômes' }).click()
  await expect(dialog.getByRole('group', { name: 'Flux' }).getByRole('radio', { name: 'Fort' })).toBeChecked()
})

test('note un symptôme hors règles et le retrouve au calendrier, en statistiques et dans l’export', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2025-03-20T12:00:00.000Z') })
  await page.goto('/')
  let dialog = await openPeriodForm(page, '2025-03-01')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog).toBeHidden()

  const day = page.getByRole('button', { name: '18 mars 2025', exact: true })
  await day.click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Noter des symptômes' }).click()
  await expect(dialog.getByRole('group', { name: 'Flux' })).toHaveCount(0)
  await dialog.getByRole('group', { name: 'Fatigue' }).getByRole('radio', { name: 'Moyen' }).check()
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText('Symptômes enregistrés sur cet appareil.')).toBeVisible()
  await page.reload()
  await expect(day).toHaveAccessibleDescription(/Symptômes ou flux notés/)
  await expect(page.locator('td:has(time[datetime="2025-03-18"]) .observation-mark')).toBeVisible()
  await expect(page.locator('td:has(time[datetime="2025-03-18"])')).not.toHaveClass(/is-period-/)

  await page.getByRole('button', { name: 'Statistiques' }).click()
  await page.getByLabel('Afficher').selectOption('fatigueIntensity')
  await expect(page.getByRole('cell', { name: 'Jour 18 : 2 sur 3' })).toBeVisible()

  await page.getByRole('button', { name: 'Réglages' }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Télécharger les données sans dates' }).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('periodperiods-analysis.json')
  expect(JSON.parse(await readFile((await download.path())!, 'utf8')).days).toEqual([{ day: 17, fatigueIntensity: 2 }])
  await page.getByText('Afficher le prompt d’analyse').click()
  await expect(page.getByLabel('Prompt d’analyse')).toHaveValue(/Ne traite pas les données manquantes/)
})

test('termine les règles en un geste et refuse un chevauchement', async ({ page }) => {
  await page.clock.install({ time: new Date('2025-03-20T12:00:00.000Z') })
  await page.goto('/')
  let dialog = await openPeriodForm(page, '2025-03-10')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  const secondDay = page.locator('td:has(time[datetime="2025-03-11"])')
  await expect(secondDay).toHaveClass(/is-period-estimated/)
  await page.getByRole('button', { name: '12 mars 2025, règles débutées le 10 mars 2025' }).click()
  await expect(dialog.locator('.day-summary')).toHaveText('Jour 3 des règles · Durée supposée, dernier jour non noté')
  await dialog.getByRole('button', { name: /Dernier jour des règles/ }).click()
  await expect(dialog).toBeHidden()
  await expect(secondDay).toHaveClass(/is-period-recorded/)
  await expect(page.getByRole('button', { name: '13 mars 2025', exact: true })).toBeVisible()

  dialog = await openPeriodForm(page, '2025-03-08')
  await dialog.getByLabel('Dernier jour').fill('2025-03-11')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(dialog.getByRole('alert')).toContainText('chevauchent les règles débutées le 10 mars 2025')
  await expect(dialog.getByLabel('Premier jour')).toBeFocused()
})

test('importe les jours Flo en conservant les réglages et signale les doublons', async ({ page }) => {
  await page.clock.install({ time: new Date('2025-03-20T12:00:00.000Z') })
  await page.goto('/')
  await page.getByRole('button', { name: 'Réglages' }).click()
  await page.getByLabel('Premier jour de la semaine').selectOption('0')
  const input = page.locator('#csv-file-input')
  const flo = JSON.stringify({
    operationalData: {
      cycles: [
        { period_start_date: '2025-01-01', period_end_date: '2025-01-02' },
        { period_start_date: '2025-01-29', period_end_date: '2025-01-30' },
        { period_start_date: '2025-02-26', period_end_date: '2025-02-27' },
      ],
    },
  })
  await input.setInputFiles({ name: 'flo.json', mimeType: 'application/json', buffer: Buffer.from(flo) })
  await expect(page.locator('.backup-action').last()).toContainText('3 période(s) à ajouter depuis Flo.')
  await page.getByRole('button', { name: 'Annuler', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Choisir un fichier Flo JSON ou CSV' })).toBeFocused()
  await input.setInputFiles({ name: 'flo.json', mimeType: 'application/json', buffer: Buffer.from(flo) })
  await expect(page.locator('.backup-action').last()).toContainText('3 période(s) à ajouter depuis Flo.')
  await page.getByRole('button', { name: 'Confirmer l’ajout' }).click()
  await expect(page.getByText('3 période(s) ajoutée(s) depuis Flo.')).toBeVisible()
  await input.setInputFiles({ name: 'flo.json', mimeType: 'application/json', buffer: Buffer.from(flo) })
  await expect(page.getByText(/Débuts déjà présents/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmer l’ajout' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Accueil' }).click()
  await expect(page.getByText('26 février 2025', { exact: true })).toHaveAttribute('datetime', '2025-02-26')
  await expect(
    page
      .getByRole('table', { name: /Calendrier pour/ })
      .getByRole('columnheader')
      .first(),
  ).toHaveAccessibleName('dimanche')
})

test('la langue anglaise persiste au rechargement', async ({ page }) => {
  await page.goto('/?view=settings')
  await page.getByLabel('Langue').selectOption('en')
  await expect(page.getByRole('heading', { name: 'Local backup' })).toBeVisible()
  await page.getByLabel('Appearance').selectOption('system')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('button', { name: 'Home' }).click()
  await expect(page.getByRole('heading', { name: 'Cycle and period tracking' })).toBeVisible()
})
