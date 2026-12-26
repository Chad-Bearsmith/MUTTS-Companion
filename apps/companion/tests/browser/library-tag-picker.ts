import type { Locator } from '@playwright/test'

export function addLibraryTagButton(scope: Locator) {
  return scope.locator('.tag-option:has(details[open]) button')
}

export function libraryTagInput(scope: Locator) {
  return scope.getByRole('searchbox', { name: 'Search Library Tags', exact: true })
}

export function libraryTagOptions(scope: Locator) {
  return scope.locator('.catalog-chooser')
}

export async function chooseLibraryTag(scope: Locator, id: string) {
  await libraryTagInput(scope).click()
  const option = libraryTagOptions(scope).locator(`[data-value=${JSON.stringify(id)}]`)
  const label = await option.evaluate((item) => item.firstChild?.textContent?.trim() ?? '')
  await option.locator("summary").click()
  return label
}
