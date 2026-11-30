import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { parseBackup } from '@mutts/core/domain/backup'
import type { CharacterBackup } from '@mutts/core/domain/backup'

async function create(page: Page, name: string) {
  const createButton = page.getByRole('button', { name: 'Create Character' })
  await expect(createButton).toBeVisible()
  await page.getByRole('textbox', { name: 'Character Name' }).fill(name)
  await createButton.click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
}

async function library(page: Page) {
  await page.getByRole('link', { name: '← Characters', exact: true }).click()
}

async function download(page: Page, label: string) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: label, exact: true }).click()
  return parseBackup(await readFile(await (await pending).path(), 'utf8'))
}

async function select(page: Page, backup: CharacterBackup | string) {
  const buffer = Buffer.from(typeof backup === 'string' ? backup : JSON.stringify(backup))
  await page.getByLabel('Restore from a JSON Backup').setInputFiles({
    name: 'mutts-backup.json',
    mimeType: 'application/json',
    buffer,
  })
}

async function readyOffline(page: Page, context: BrowserContext, url: string) {
  await page.goto(url)
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await context.setOffline(true)
}

test('exports an individual character and restores the full library offline into a clean profile', async ({ page, context, browser }) => {
  await readyOffline(page, context, '/')
  await create(page, 'Élan')
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await page.getByRole('group', { name: 'Health', exact: true }).getByRole('spinbutton', { name: 'Build Points', exact: true }).fill('80')
  await page.getByRole('button', { name: 'Save Sheet' }).click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
  const single = await download(page, 'Export')
  expect(single.characters.map(({ name }) => name)).toEqual(['Élan'])
  expect(single.characters[0].sheet.health.buildPoints).toBe(80)
  await library(page)
  await create(page, 'Rowan')
  await library(page)
  const full = await download(page, 'Export Library')
  expect(full.characters).toHaveLength(2)

  const fresh = await browser.newContext({ viewport: { width: 360, height: 800 } })
  try {
    const restore = await fresh.newPage()
    await readyOffline(restore, fresh, new URL(page.url()).origin)
    await select(restore, full)
    await expect(restore.getByRole('heading', { name: 'Restore Preview' })).toBeVisible()
    expect(await restore.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await expect(restore.getByRole('link', { name: 'Élan' })).toHaveCount(0)
    await restore.getByRole('button', { name: 'Restore Backup', exact: true }).click()
    await expect(restore.getByRole('status').filter({ hasText: 'Restored 2 characters.' })).toBeVisible()
    await restore.reload()
    const roundTrip = await download(restore, 'Export Library')
    expect(roundTrip.characters).toEqual(full.characters)
  } finally {
    await fresh.close()
  }
})

test('ID collisions default to a copy and replacement can preserve the previous version in a file', async ({ page }) => {
  await page.goto('/')
  await create(page, 'Saved name')
  const backup = await download(page, 'Export')
  backup.characters[0].name = 'Imported name'
  await library(page)
  await select(page, backup)
  await expect(page.getByText(/Will import as a copy/)).toBeVisible()
  await page.getByRole('button', { name: 'Restore Backup', exact: true }).click()
  await expect(page.getByText('Restored 1 character.', { exact: true })).toBeVisible()
  const copy = await download(page, 'Export Library')
  expect(copy.characters).toHaveLength(2)
  expect(copy.characters.find(({ name }) => name === 'Imported name')?.id).not.toBe(backup.characters[0].id)

  await select(page, backup)
  const before = await download(page, 'Export Saved Version of Saved name')
  expect(before.characters[0].name).toBe('Saved name')
  await page.getByRole('checkbox', { name: 'Replace saved character Saved name' }).check()
  await page.getByRole('button', { name: 'Restore & Replace Selected' }).click()
  await expect(page.getByRole('link', { name: 'Imported name', exact: true })).toHaveCount(2)
  expect((await download(page, 'Export Library')).characters).toHaveLength(2)
})

test('invalid files and stale previews leave the whole library intact', async ({ page, context }) => {
  await page.goto('/')
  await create(page, 'Saved name')
  const savedUrl = page.url()
  const backup = await download(page, 'Export')
  await library(page)

  await select(page, '{')
  await expect(page.getByRole('alert')).toContainText('valid JSON')
  await select(page, JSON.stringify({ ...backup, schemaVersion: 99 }))
  await expect(page.getByRole('alert')).toContainText('unsupported format version')
  expect((await download(page, 'Export Library')).characters).toEqual(backup.characters)

  backup.characters.unshift({
    ...backup.characters[0],
    id: '1726c574-6a99-40b5-9f66-9ce73a19d72a',
    name: 'New character in file',
  })
  await select(page, backup)
  await page.getByRole('checkbox', { name: 'Replace saved character Saved name' }).check()
  const otherTab = await context.newPage()
  await otherTab.goto(savedUrl)
  await otherTab.getByRole('link', { name: 'Build', exact: true }).click()
  await otherTab.getByRole('textbox', { name: 'Character Name' }).fill('Newer saved name')
  await otherTab.getByRole('button', { name: 'Save Sheet' }).click()
  await expect(otherTab.getByRole('heading', { name: 'Newer saved name' })).toBeVisible()

  await page.getByRole('button', { name: 'Restore & Replace Selected' }).click()
  await expect(page.getByRole('alert')).toContainText('library changed after preview')
  await expect(page.getByRole('checkbox', { name: 'Replace saved character Newer saved name' })).not.toBeChecked()
  const result = await download(page, 'Export Library')
  expect(result.characters.map(({ name }) => name)).toEqual(['Newer saved name'])
})

test('the v.39 Ally backup restores offline with its custom layout, pack and Independent state', async ({ page, context }) => {
  const file = await readFile('tests/fixtures/backups/v18-ally.json', 'utf8')
  const original = JSON.parse(file)
  await readyOffline(page, context, '/')
  await select(page, file)
  await page.getByRole('button', { name: 'Restore Backup', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Restored 1 character.' })).toBeVisible()
  await page.reload()
  const restored = await download(page, 'Export Library')
  expect(restored.characters).toEqual(original.characters)
  expect(restored.contentPacks).toEqual(original.contentPacks)
})
