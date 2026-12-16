import { expect, type Page } from '@playwright/test'

export async function openPeriodForm(page: Page, date: string) {
  await page.getByRole('button', { name: 'Ajouter un événement' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Jour', { exact: true }).fill(date)
  await dialog.getByRole('button', { name: 'Mes règles ont commencé ce jour' }).click()
  return dialog
}

export async function recordStart(page: Page, date: string) {
  const dialog = await openPeriodForm(page, date)
  await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Période enregistrée sur cet appareil.')).toBeVisible()
}
