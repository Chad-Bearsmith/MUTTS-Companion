import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function create(page: Page, name: string) {
  const createButton = page.getByRole('button', { name: 'Create character' })
  await expect(createButton).toBeVisible()
  await page.getByRole('textbox', { name: 'Character name' }).fill(name)
  await createButton.click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

async function rename(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Character name' }).fill(name)
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

test('reopens two renamed characters after an offline reload', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
  await create(page, 'Rowan')
  const rowanUrl = page.url()
  await rename(page, 'Rowan Vale')
  await page.getByRole('link', { name: 'Characters', exact: false }).click()
  await create(page, 'Aster')
  await rename(page, 'Aster Reed')
  await page.getByRole('link', { name: 'Characters', exact: false }).click()

  await context.setOffline(true)
  const response = await page.reload()
  expect(response?.fromServiceWorker()).toBe(true)
  await expect(page.getByRole('link', { name: 'Rowan Vale' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.getByRole('link', { name: 'Aster Reed' }).click()
  await expect(page.getByRole('heading', { name: 'Aster Reed', exact: true })).toBeVisible()

  const newTab = await context.newPage()
  await newTab.goto(rowanUrl)
  await expect(newTab.getByRole('heading', { name: 'Rowan Vale', exact: true })).toBeVisible()
  expect(await newTab.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('a stale rename preserves the newer record and keeps the unsaved draft', async ({ page, context }) => {
  await page.goto('/')
  await create(page, 'Rowan')
  const staleTab = await context.newPage()
  await staleTab.goto(page.url())
  await expect(staleTab.getByRole('heading', { name: 'Rowan', exact: true })).toBeVisible()

  await rename(page, 'Rowan Vale')
  await staleTab.getByRole('textbox', { name: 'Character name' }).fill('Rowan Moss')
  await staleTab.getByRole('button', { name: 'Save name' }).click()
  await expect(staleTab.getByRole('alert')).toContainText('changed in another tab')
  await expect(staleTab.getByRole('heading', { name: 'Rowan Vale', exact: true })).toBeVisible()
  await expect(staleTab.getByRole('textbox', { name: 'Character name' })).toHaveValue('Rowan Moss')
  await rename(staleTab, 'Rowan Moss')
})
