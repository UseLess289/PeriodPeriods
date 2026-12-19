import { expect, test } from '@playwright/test'
import { recordStart } from './record-start'

test('blends calculated phases and explains an ovulation day and a future day', async ({ page }) => {
  await page.clock.install({ time: new Date('2025-03-26T12:00:00.000Z') })
  await page.goto('/')

  for (const date of ['2025-01-01', '2025-01-29', '2025-02-26', '2025-03-26']) {
    await recordStart(page, date)
  }

  await page.getByRole('button', { name: 'Mois suivant' }).click()
  const calendar = page.getByRole('table', { name: 'Calendrier pour avril 2025' })
  await expect(calendar).toBeVisible()

  const day = (date: string) => calendar.locator(`td:has(time[datetime="${date}"])`)
  const line = (date: string) => day(date).locator('.calendar-phase-line')
  // The day before the ovulation window and its first day meet halfway between both colors.
  for (const date of ['2025-04-07', '2025-04-08']) {
    await expect(line(date)).toHaveAttribute(
      'style',
      /linear-gradient\(90deg.*var\(--phase-follicular\).*var\(--phase-ovulatory\)/,
    )
  }
  await expect(line('2025-04-09')).not.toHaveAttribute('style', /linear-gradient/)
  await expect(day('2025-04-09')).toHaveClass(/is-ovulation-center/)

  const legend = page.getByRole('list', { name: 'Légende du calendrier' })
  await expect(legend.getByText('Ovulation estimée')).toHaveCount(1)
  await expect(page.getByRole('list', { name: 'Phases estimées du cycle' })).toHaveCount(0)

  await day('2025-04-09').getByRole('button').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: '9 avril 2025' })).toBeVisible()
  await expect(dialog.locator('.day-summary')).toHaveText(
    'Jour 15 du cycle · Ovulation estimée, calculée à partir de tes dates',
  )
  await expect(dialog.locator('input')).toHaveCount(0)
  await expect(dialog.getByRole('button')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'Fermer' }).click()
  await expect(dialog).toBeHidden()
  await expect(day('2025-04-09').getByRole('button')).toBeFocused()
})

test('uses equal-width bottom navigation and shows Add only on Home', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')

  const navButtons = page.locator('.bottom-nav .nav-button')
  const addButton = page.getByRole('button', { name: 'Ajouter un événement' })
  const widths = await navButtons.evaluateAll((buttons) =>
    buttons.map((button) => button.getBoundingClientRect().width),
  )
  expect(widths).toHaveLength(3)
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1)
  expect(Math.min(...widths)).toBeGreaterThan(44)
  await expect(addButton).toBeVisible()

  await page.getByRole('button', { name: 'Statistiques' }).click()
  await expect(page.getByRole('heading', { name: 'Statistiques' })).toBeVisible()
  await expect(addButton).toHaveCount(0)

  await page.getByRole('button', { name: 'Réglages' }).click()
  await expect(page.getByRole('heading', { name: 'Réglages' })).toBeVisible()
  await expect(addButton).toHaveCount(0)

  await page.getByRole('button', { name: 'Accueil' }).click()
  await expect(addButton).toBeVisible()
})

test('offers the same four labelled ratings for every symptom', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajouter un événement' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Noter des symptômes' }).click()
  const groups = dialog.getByRole('group')
  await expect(groups).toHaveCount(3)
  for (const group of await groups.all()) {
    await expect(group.getByRole('radio')).toHaveCount(4)
    await expect(group.getByRole('radio', { name: 'Pas noté' })).toBeChecked()
  }
  const headache = dialog.getByRole('group', { name: 'Maux de tête' })
  await headache.getByRole('radio', { name: 'Pas noté' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(headache.getByRole('radio', { name: 'Léger' })).toBeChecked()
})
