import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const examplePath = new URL('../../data/examples/content-pack.json', import.meta.url)

async function preview(page: Page, pack: unknown) {
  await page.getByLabel('Content pack file').setInputFiles({
    name: 'pack.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)),
  })
  return page.getByRole('region', { name: 'Pack preview', exact: true })
}

test('explicitly installed local pack versions reopen offline and resolve local dependencies', async ({ page, context }) => {
  const pack = JSON.parse(await readFile(examplePath, 'utf8'))
  await page.goto('/#/system/packs')
  await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
  await context.setOffline(true)
  const installed = page.getByRole('region', { name: 'Installed packs', exact: true })

  const first = await preview(page, pack)
  await expect(installed.getByText('No local packs installed.')).toBeVisible()
  await first.getByRole('button', { name: 'Install pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  const v1 = installed.getByRole('button', { name: 'Review Example Table Pack 1.0.0', exact: true })
  await expect(v1).toBeVisible()

  const { manifest, ...rest } = pack
  const same = await preview(page, { ...rest, manifest })
  await expect(same.getByText('This version is installed locally.', { exact: true })).toBeVisible()
  await expect(same.getByRole('button', { name: 'Install pack', exact: true })).toHaveCount(0)

  const changed = { ...pack, tags: [{ ...pack.tags[0], ruleText: 'Updated example text.' }] }
  const conflict = await preview(page, changed)
  await expect(conflict.getByRole('alert')).toContainText('Different content is already installed')
  await expect(conflict.getByRole('button', { name: 'Install pack', exact: true })).toBeDisabled()
  const second = await preview(page, { ...changed, manifest: { ...manifest, contentVersion: '2.0.0' } })
  await second.getByRole('button', { name: 'Install pack', exact: true }).click()
  const v2 = installed.getByRole('button', { name: 'Review Example Table Pack 2.0.0', exact: true })
  await expect(v1).toBeVisible()
  await expect(v2).toBeVisible()

  const dependent = await preview(page, {
    ...pack,
    manifest: {
      ...manifest, packId: 'example.dependent', displayName: 'Dependent Example',
      dependencies: [{ packId: 'example.table', contentVersion: '1.0.0' }],
    },
  })
  await dependent.getByRole('button', { name: 'Install pack', exact: true }).click()
  await expect(page.getByText('Installed Dependent Example 1.0.0.', { exact: true })).toBeVisible()
  await v1.click()
  await first.getByText('Example Note · Unique Tag', { exact: true }).click()
  await expect(first.getByText('Sample text for testing the preview.', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('a stale preview in another tab cannot overwrite the installed version', async ({ page, context }) => {
  const pack = JSON.parse(await readFile(examplePath, 'utf8'))
  await page.goto('/#/system/packs')
  const other = await context.newPage()
  await other.goto(page.url())
  const first = await preview(page, pack)
  const competing = await preview(other, {
    ...pack, tags: [{ ...pack.tags[0], ruleText: 'Competing text from another tab.' }],
  })
  const rivalInstall = competing.getByRole('button', { name: 'Install pack', exact: true })
  await expect(rivalInstall).toBeEnabled()
  await first.getByRole('button', { name: 'Install pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()
  await rivalInstall.click()
  await expect(competing.getByRole('alert')).toContainText('Different content is already installed')
  await expect(rivalInstall).toBeDisabled()

  await other.getByRole('button', { name: 'Review Example Table Pack 1.0.0', exact: true }).click()
  await competing.getByText('Example Note · Unique Tag', { exact: true }).click()
  await expect(competing.getByText('Sample text for testing the preview.', { exact: true })).toBeVisible()
})
