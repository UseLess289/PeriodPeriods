import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { recordStart } from './record-start'

test('blends phase boundaries after importing the estimations fixture', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-25T12:00:00.000Z') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')

  await page.getByRole('button', { name: 'Réglages' }).click()
  await page.locator('#period-backup-file').setInputFiles(resolve(process.cwd(), 'test/estimations.json'))
  await page.getByRole('button', { name: 'Remplacer les données actuelles' }).click()
  await expect(page.locator('#backup-import-status')).toContainText('Sauvegarde importée.')
  await page.getByRole('button', { name: 'Accueil' }).click()

  const calendar = page.getByRole('table', { name: 'Calendrier pour novembre 2026' })
  const cell = (date: string) => calendar.locator(`td:has(time[datetime="${date}"])`)
  const line = (date: string) => cell(date).locator('.calendar-phase-line')
  await expect(cell('2026-11-20')).toHaveClass(/is-period-estimated/)
  // No blend from a recorded period: only calculated phases fade into each other.
  await expect(line('2026-11-21')).toHaveAttribute('style', /var\(--phase-follicular\)/)
  await expect(line('2026-11-21')).not.toHaveAttribute('style', /linear-gradient/)
  for (const date of ['2026-11-28', '2026-11-29']) {
    await expect(line(date)).toHaveAttribute(
      'style',
      /linear-gradient.*var\(--phase-follicular\).*var\(--phase-ovulatory\)/,
    )
  }

  await page.getByRole('button', { name: 'Mois suivant' }).click()
  const december = page.getByRole('table', { name: 'Calendrier pour décembre 2026' })
  await expect(december.locator('td:has(time[datetime="2026-12-12"]) .calendar-phase-line')).toHaveAttribute(
    'style',
    /linear-gradient.*var\(--phase-luteal\).*var\(--phase-menstrual\)/,
  )
})

test('outlines a future recorded start instead of the forecast it coincides with, and lets it be edited', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-11-25T12:00:00.000Z') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')

  await page.getByRole('button', { name: 'Réglages' }).click()
  await page.locator('#period-backup-file').setInputFiles(resolve(process.cwd(), 'test/stats-demo-backup.json'))
  await page.getByRole('button', { name: 'Remplacer les données actuelles' }).click()
  await expect(page.locator('#backup-import-status')).toContainText('Sauvegarde importée.')
  await page.getByRole('button', { name: 'Accueil' }).click()

  const november = page.getByRole('table', { name: 'Calendrier pour novembre 2026' })
  const recordedStart = november.locator('time[datetime="2026-11-25"]').locator('xpath=../..')
  await expect(recordedStart).toHaveClass(/is-period-recorded/)
  await expect(recordedStart).not.toHaveClass(/is-period-estimated/)

  await page.getByRole('button', { name: 'Mois suivant' }).click()
  const december = page.getByRole('table', { name: 'Calendrier pour décembre 2026' })
  const predictedAndRecordedStart = december.locator('time[datetime="2026-12-25"]').locator('xpath=../..')
  await expect(predictedAndRecordedStart).toHaveClass(/is-future-start/)
  await expect(predictedAndRecordedStart).not.toHaveClass(/is-period-estimated/)
  await predictedAndRecordedStart.getByRole('button').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.day-summary')).toContainText('Début enregistré pour une date à venir')
  await dialog.getByRole('button', { name: /Modifier ces règles/ }).click()
  await expect(dialog.getByLabel('Premier jour')).toHaveValue('2026-12-25')
})

test('draws default-duration days as an estimate, unlike the recorded start', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-25T12:00:00.000Z') })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')

  await page.getByRole('button', { name: 'Réglages' }).click()
  await page.locator('#period-backup-file').setInputFiles(resolve(process.cwd(), 'test/estimations.json'))
  await page.getByRole('button', { name: 'Remplacer les données actuelles' }).click()
  await expect(page.locator('#backup-import-status')).toContainText('Sauvegarde importée.')
  await page.getByRole('button', { name: 'Accueil' }).click()

  await recordStart(page, '2026-11-25')
  const calendar = page.getByRole('table', { name: 'Calendrier pour novembre 2026' })
  const startCell = calendar.locator('td:has(time[datetime="2026-11-25"])')
  const firstGuideCell = calendar.locator('td:has(time[datetime="2026-11-26"])')

  await expect(startCell).toHaveClass(/is-period-recorded/)
  await expect(firstGuideCell).toHaveClass(/is-period-estimated/)
  await expect(firstGuideCell.getByRole('button')).toHaveAccessibleDescription(/Durée supposée, dernier jour non noté/)
  const [startColor, guideColor] = await Promise.all([
    startCell.evaluate((element) => getComputedStyle(element, '::before').backgroundColor),
    firstGuideCell.evaluate((element) => getComputedStyle(element, '::before').backgroundColor),
  ])
  expect(guideColor).not.toBe('rgba(0, 0, 0, 0)')
  expect(guideColor).not.toBe(startColor)

  for (const date of ['2026-11-27', '2026-11-28', '2026-11-29']) {
    await expect(calendar.locator(`td:has(time[datetime="${date}"])`)).toHaveClass(/is-period-estimated/)
  }
})
