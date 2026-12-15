import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export async function openSheetActions(page: Page) {
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await expect(page.locator('.sheet-footer')).toBeVisible()
}

export async function waitForBuildSave(page: Page) {
  await expect(page.locator('form.sheet-form:not([data-save-pending])')).toBeVisible()
}
