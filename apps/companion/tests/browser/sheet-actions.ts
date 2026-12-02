import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export async function openSheetActions(page: Page) {
  await page.getByRole('link', { name: 'Details', exact: true }).click()
  await expect(page.locator('.sheet-footer')).toBeVisible()
}
