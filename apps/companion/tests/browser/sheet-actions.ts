import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export async function openSheetActions(page: Page) {
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await expect(page.locator('.sheet-footer')).toBeVisible()
}

export async function waitForBuildSave(page: Page) {
  await expect(page.locator('form.sheet-form:not([data-save-pending])')).toBeVisible()
}

export async function openTextFiles(page:Page) {
  const files=page.locator('dialog.library-choice .choice-tree > .choice-node > .choice-row > .choice-toggle')
  await files.first().waitFor()
  for (const file of await files.all()) {
    await expect(file).toHaveAttribute('aria-expanded','false')
    await file.click()
  }
}

export async function classifyTextFiles(page: Page, types: ('character' | 'enemy')[]) {
  await openTextFiles(page)
  const fields = page.getByRole('combobox', { name: 'Sheet Type', exact: true })
  // Each classified file leaves Review, moving the next file to the first row.
  for (const [index, type] of types.entries()) {
    await expect(fields).toHaveCount(types.length - index)
    await fields.first().selectOption(type)
  }
}
