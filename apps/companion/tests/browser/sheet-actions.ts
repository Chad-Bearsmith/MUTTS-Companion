import type { Page } from '@playwright/test'

export async function openSheetActions(page: Page) {
  await page.getByRole('link', { name: 'Details', exact: true }).click()
  await page.getByText('Sheet actions', { exact: true }).click()
}
