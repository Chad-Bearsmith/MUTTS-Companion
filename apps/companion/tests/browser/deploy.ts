import { expect, type Page } from '@playwright/test'

export async function initiative(page: Page, order: string[]) {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.locator('.combat-position,.zo-grid')).toHaveCount(0)
  await button('Start Combat').click()
  await page.getByRole('combobox', { name: 'Entry', exact: true }).selectOption('manual')
  for (const [i, name] of order.entries()) {
    await page
      .locator('.shared-order-row')
      .filter({ hasText: name })
      .getByLabel('Initiative', { exact: true })
      .fill(String(60 - i))
  }
  await button('Confirm & Start Combat').click()
}
export async function deploy(page: Page, zone = 2) {
  await page.getByRole('combobox', { name: 'Combat Zone', exact: true }).selectOption(String(zone))
  await page.getByRole('button', { name: 'Confirm Deployment', exact: true }).click()
}
