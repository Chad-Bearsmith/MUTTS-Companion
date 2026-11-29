import { expect, test } from '@playwright/test'

test('System searches and filters the versioned Tag reference offline at phone width', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'System', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'System', exact: true })).toBeVisible()

  await context.setOffline(true)
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  await expect(page.getByText('MUTTS Core 0.1.0', { exact: true })).toBeVisible()
  await expect(page.getByText('18 Tags found', { exact: true })).toBeVisible()
  const category = page.getByRole('combobox', { name: 'Category', exact: true })
  await category.selectOption('Range')
  await expect(page.getByText('8 Tags found', { exact: true })).toBeVisible()
  const search = page.getByRole('searchbox', { name: 'Search Tags' })
  await search.fill('[Self Only]')
  await expect(page.getByText('1 Tag found', { exact: true })).toBeVisible()
  await page.getByText('[Self Only] · −20 BP', { exact: true }).click()
  await expect(page.getByText('Source section · Range Tags')).toBeVisible()

  await search.fill('')
  await category.selectOption('Function')
  await page.getByRole('combobox', { name: 'Context', exact: true }).selectOption('Flaw')
  await expect(page.getByText('1 Tag found', { exact: true })).toBeVisible()
  await page.getByText('[Flaw] · Inherent', { exact: true }).click()
  await expect(page.getByText('Source section · Flaw Function Tags')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
