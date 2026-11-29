import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createBackup, parseBackup } from '../../src/domain/backup'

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

test('a character keeps its selected Tag version after a newer pack installs and after backup restore', async ({ page, context, browser }) => {
  const pack = JSON.parse(await readFile(examplePath, 'utf8'))
  await page.goto('/#/system/packs')
  await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await (await preview(page, {
    ...pack, manifest: { ...pack.manifest, packId: 'example.shared', displayName: 'Shared Example' },
  })).getByRole('button', { name: 'Install pack', exact: true }).click()
  await expect(page.getByText('Installed Shared Example 1.0.0.', { exact: true })).toBeVisible()
  pack.manifest.dependencies.push({ packId: 'example.shared', contentVersion: '1.0.0' })
  await (await preview(page, pack)).getByRole('button', { name: 'Install pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'MUTTS Companion', exact: true }).click()
  await page.getByRole('textbox', { name: 'Character name', exact: true }).fill('Pack Hero')
  await page.getByRole('button', { name: 'Create character', exact: true }).click()
  const skills = page.getByRole('region', { name: 'Skills', exact: true })
  await skills.getByRole('button', { name: 'Add Skill', exact: true }).click()
  await skills.getByLabel('Skill name', { exact: true }).fill('Preview Skill')
  await skills.getByRole('button', { name: 'Add Tag', exact: true }).click()
  const tags = skills.getByRole('combobox', { name: 'Library Tag', exact: true })
  await expect(tags.getByRole('option', { name: /^Example Note/ })).toHaveCount(0)

  await page.getByText('Content packs', { exact: true }).click()
  const pick = page.getByRole('combobox', { name: 'Example Table Pack · example.table', exact: true })
  await pick.selectOption({ label: '1.0.0' })
  await tags.selectOption({ label: 'Example Note · Unique · 0 BP · Example Table Pack 1.0.0' })
  await skills.getByRole('button', { name: 'Copy Tag to Build', exact: true }).click()
  await page.getByRole('button', { name: 'Save sheet', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Play', exact: true })).toBeVisible()
  const characterUrl = page.url()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export character', exact: true }).click()
  const backup = await readFile(await (await download).path())
  const archive = parseBackup(backup.toString())
  const [record] = archive.characters
  expect(archive.contentPacks?.map(({ manifest }) => manifest.packId)).toEqual(['example.table', 'example.shared'])
  expect(record.selectedPacks).toEqual([{ packId: 'example.table', contentVersion: '1.0.0', rulesRevision: pack.manifest.rulesRevision }])
  expect(record.packLocks).toEqual(record.selectedPacks)

  await page.goto('/#/system/packs')
  await (await preview(page, {
    ...pack,
    manifest: { ...pack.manifest, contentVersion: '2.0.0' },
    tags: [{ ...pack.tags[0], label: 'Revised Note', ruleText: 'Second version text.', cost: { kind: 'fixed', amount: 5, unit: 'BP' } }],
  })).getByRole('button', { name: 'Install pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 2.0.0.', { exact: true })).toBeVisible()

  await page.goto(characterUrl)
  await page.getByRole('link', { name: 'Open Build', exact: true }).click()
  await page.getByText('Content packs · 1 selected', { exact: true }).click()
  await expect(pick.locator('option:checked')).toHaveText('1.0.0')
  const migration = page.getByText('Preview pack migration', { exact: true })
  await migration.click()
  await page.getByRole('combobox', { name: 'Current pack version', exact: true }).selectOption({ label: 'example.table 1.0.0' })
  await page.getByRole('combobox', { name: 'Target pack version', exact: true }).selectOption({ label: '2.0.0' })
  const comparison = page.getByRole('region', { name: 'example.table · 1.0.0 → 2.0.0', exact: true })
  await expect(comparison.getByText('Tag definitions · 0 added · 0 removed · 1 changed', { exact: true })).toBeVisible()
  await comparison.getByText('Preview Skill · Example Note · Review', { exact: true }).click()
  await expect(comparison.getByText('Target rule · Second version text.', { exact: true })).toBeVisible()
  await expect(comparison.getByText('5 BP', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await migration.click()
  await expect(page.getByRole('button', { name: 'Discard draft', exact: true })).toHaveCount(0)
  await expect(pick.locator('option:checked')).toHaveText('1.0.0')
  await skills.getByRole('button', { name: 'Add Tag', exact: true }).click()
  await expect(tags.getByRole('option', { name: /Example Note.*Example Table Pack 1.0.0/ })).toHaveCount(1)
  await expect(tags.getByRole('option', { name: /^Revised Note/ })).toHaveCount(0)
  await pick.selectOption({ label: '2.0.0' })
  await page.getByRole('button', { name: 'Save sheet', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('This character uses versions 2.0.0 and 1.0.0 of example.table')

  const fresh = await browser.newContext({ viewport: { width: 360, height: 800 } })
  try {
    const restored = await fresh.newPage()
    await restored.goto(new URL(characterUrl).origin)
    await expect(restored.getByText('Ready offline', { exact: true })).toBeVisible()
    await fresh.setOffline(true)
    await restored.getByLabel('Restore from a JSON backup').setInputFiles({
      name: 'character.json', mimeType: 'application/json', buffer: backup,
    })
    await expect(restored.getByText('2 pack versions will be installed.', { exact: true })).toBeVisible()
    await restored.getByRole('button', { name: 'Restore backup', exact: true }).click()
    await restored.getByRole('link', { name: 'Pack Hero', exact: true }).click()
    await restored.getByText(/Preview Skill.*\[Example Note\]/).click()
    await expect(restored.getByText('Sample text for testing the preview.', { exact: true })).toBeVisible()
    await restored.getByRole('link', { name: 'Open Build', exact: true }).click()
    await restored.getByText('Content packs · 1 selected', { exact: true }).click()
    const restoredPick = restored.getByRole('combobox', { name: 'Example Table Pack · example.table', exact: true })
    await expect(restoredPick.locator('option:checked')).toHaveText('1.0.0')
    const restoredSkills = restored.getByRole('region', { name: 'Skills', exact: true })
    await restoredSkills.getByRole('button', { name: 'Add Tag', exact: true }).click()
    const restoredTags = restoredSkills.getByRole('combobox', { name: 'Library Tag', exact: true })
    await expect(restoredTags.getByRole('option', { name: /Example Note.*Example Table Pack 1.0.0/ })).toHaveCount(1)
    await expect(restoredTags.getByRole('option', { name: /Example Note.*Shared Example 1.0.0/ })).toHaveCount(1)
    await restored.getByRole('button', { name: 'Save sheet', exact: true }).click()
    await expect(restored.getByRole('heading', { name: 'Play', exact: true })).toBeVisible()
  } finally {
    await fresh.close()
  }
})

test('an installed pack conflict added after preview prevents the whole backup restore', async ({ page, context }) => {
  const shared = JSON.parse(await readFile(examplePath, 'utf8'))
  const selected = {
    ...shared,
    manifest: {
      ...shared.manifest, packId: 'example.dependent', displayName: 'Dependent Example',
      dependencies: [{ packId: 'example.table', contentVersion: '1.0.0' }],
    },
  }
  const { packId, contentVersion, rulesRevision } = selected.manifest
  const backup = createBackup([{
    id: '50a5f8d3-bb58-4ba7-ba55-823057d92c82', name: 'Blocked Hero', revision: 1,
    createdAt: '2026-11-27T01:00:00.000Z', updatedAt: '2026-11-28T01:00:00.000Z',
    selectedPacks: [{ packId, contentVersion, rulesRevision }],
  }], [selected, shared])

  await page.goto('/')
  await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.getByLabel('Restore from a JSON backup').setInputFiles({
    name: 'character.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(page.getByText('2 pack versions will be installed.', { exact: true })).toBeVisible()
  const restore = page.getByRole('button', { name: 'Restore backup', exact: true })
  await expect(restore).toBeEnabled()

  const other = await context.newPage()
  await other.goto(new URL('/#/system/packs', page.url()).href)
  const conflicting = { ...shared, tags: [{ ...shared.tags[0], ruleText: 'Competing version content.' }] }
  await (await preview(other, conflicting)).getByRole('button', { name: 'Install pack', exact: true }).click()
  await expect(other.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()

  await restore.click()
  await expect(page.getByRole('alert')).toContainText('Different content is already installed for example.table@1.0.0.')
  await expect(restore).toBeDisabled()
  await expect(page.getByRole('link', { name: 'Blocked Hero', exact: true })).toHaveCount(0)
  await other.reload()
  await expect(other.getByRole('button', { name: 'Review Example Table Pack 1.0.0', exact: true })).toBeVisible()
  await expect(other.getByRole('button', { name: 'Review Dependent Example 1.0.0', exact: true })).toHaveCount(0)
})
