import type { Locator } from '@playwright/test'

export function libraryTagInput(scope: Locator) {
  return scope.getByRole('combobox', { name: 'Search Library Tags', exact: true })
}

export function libraryTagOptions(scope: Locator) {
  return scope.getByRole('listbox', { name: 'Search Library Tags suggestions', exact: true })
}

export async function chooseLibraryTag(scope: Locator, id: string) {
  await libraryTagInput(scope).click()
  const option = libraryTagOptions(scope).locator(`[data-value=${JSON.stringify(id)}]`)
  const label = await option.evaluate((item) => item.firstChild?.textContent?.trim() ?? '')
  await option.click()
  return label
}
