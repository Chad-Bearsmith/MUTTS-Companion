import { libraryTagInput, libraryTagOptions } from './library-tag-picker'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'

const examplePath = new URL('../../examples/content-pack.json', import.meta.url)

async function preview(page: Page, pack: unknown) {
  await page.getByLabel('Content Pack File').setInputFiles({
    name: 'pack.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)),
  })
  return page.getByRole('region', { name: 'Pack Preview', exact: true })
}

test('explicitly installed local pack versions reopen offline and resolve local dependencies', async ({ page, context }) => {
  const pack = JSON.parse(await readFile(examplePath, 'utf8'))
  await page.goto('/#/system/packs')
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await context.setOffline(true)
  const installed = page.getByRole('region', { name: 'Installed Packs', exact: true })

  const first = await preview(page, pack)
  await expect(installed.getByText('No local packs installed.')).toBeVisible()
  await first.getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  const v1 = installed.getByRole('button', { name: 'Review Example Table Pack 1.0.0', exact: true })
  await expect(v1).toBeVisible()

  const { manifest, ...rest } = pack
  const same = await preview(page, { ...rest, manifest })
  await expect(same.getByText('This version is installed locally.', { exact: true })).toBeVisible()
  await expect(same.getByRole('button', { name: 'Install Pack', exact: true })).toHaveCount(0)

  const changed = { ...pack, tags: [{ ...pack.tags[0], ruleText: 'Updated example text.' }] }
  const conflict = await preview(page, changed)
  await expect(conflict.getByRole('alert')).toContainText('Different content is already installed')
  await expect(conflict.getByRole('button', { name: 'Install Pack', exact: true })).toBeDisabled()
  const second = await preview(page, { ...changed, manifest: { ...manifest, contentVersion: '2.0.0' } })
  await second.getByRole('button', { name: 'Install Pack', exact: true }).click()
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
  await dependent.getByRole('button', { name: 'Install Pack', exact: true }).click()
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
  const rivalInstall = competing.getByRole('button', { name: 'Install Pack', exact: true })
  await expect(rivalInstall).toBeEnabled()
  await first.getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()
  await rivalInstall.click()
  await expect(competing.getByRole('alert')).toContainText('Different content is already installed')
  await expect(rivalInstall).toBeDisabled()

  await other.getByRole('button', { name: 'Review Example Table Pack 1.0.0', exact: true }).click()
  await competing.getByText('Example Note · Unique Tag', { exact: true }).click()
  await expect(competing.getByText('Sample text for testing the preview.', { exact: true })).toBeVisible()
})

test('offline migration requires a backup and confirmation, and the backup restores the original version', async ({ page, context, browser }) => {
  const pack = JSON.parse(await readFile(examplePath, 'utf8'))
  pack.tags.push({ ...pack.tags[0], id: 'unique.removed-note', label: 'Removed Note', ruleText: 'Text for the removed Tag.' })
  await page.goto('/#/system/packs')
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await context.setOffline(true)
  await (await preview(page, {
    ...pack, manifest: { ...pack.manifest, packId: 'example.shared', displayName: 'Shared Example' },
  })).getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Shared Example 1.0.0.', { exact: true })).toBeVisible()
  pack.manifest.dependencies.push({ packId: 'example.shared', contentVersion: '1.0.0' })
  await (await preview(page, pack)).getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'MUTTS Companion', exact: true }).click()
  await page.getByRole('textbox', { name: 'Character Name', exact: true }).fill('Pack Hero')
  await page.getByRole('button', { name: 'Create Character', exact: true }).click()
  const skills = page.getByRole('region', { name: 'Skills', exact: true })
  await skills.getByRole('button', { name: 'Add Skill', exact: true }).click()
  await skills.locator('details[id^="build-skill-"]').last().locator(':scope > summary').click()
  await skills.getByLabel('Skill Name', { exact: true }).fill('Preview Skill')
  await skills.getByRole('button', { name: 'Add Tag', exact: true }).click()
  const tags = libraryTagInput(skills)
  const suggestions = libraryTagOptions(skills)
  await tags.fill('Example Note')
  await expect(skills.getByText('No matching Tags')).toBeVisible()

  await page.getByText('Content Packs', { exact: true }).click()
  const pick = page.getByRole('combobox', { name: 'Example Table Pack · example.table', exact: true })
  await pick.selectOption({ label: '1.0.0' })
  await tags.click()
  await suggestions.getByRole('option', { name: /^Example Note.*Example Table Pack 1.0.0/ }).click()
  await skills.getByRole('button', { name: 'Copy Tag to Build', exact: true }).click()
  await skills.locator('.tag-editor').last().locator(':scope > summary').click()
  await skills.getByRole('button', { name: 'Add Tag', exact: true }).click()
  await tags.fill('Removed Note')
  await suggestions.getByRole('option', { name: /^Removed Note.*Example Table Pack 1.0.0/ }).click()
  await skills.getByRole('button', { name: 'Copy Tag to Build', exact: true }).click()
  await skills.locator('.tag-editor').last().locator(':scope > summary').click()
  await page.getByRole('button', { name: 'Save Sheet', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Increase Action Points', exact: true }).click()
  await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('1')
  const characterUrl = page.url()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const backup = await readFile(await (await download).path())
  const archive = parseBackup(backup.toString())
  const [record] = archive.characters
  expect(archive.contentPacks?.map(({ manifest }) => manifest.packId)).toEqual(['example.table', 'example.shared'])
  expect(record.selectedPacks).toEqual([{ packId: 'example.table', contentVersion: '1.0.0', rulesRevision: pack.manifest.rulesRevision }])
  expect(record.packLocks).toEqual(record.selectedPacks)
  expect(record.play?.root.ap).toBe(1)

  await page.goto('/#/system/packs')
  await (await preview(page, {
    ...pack,
    manifest: { ...pack.manifest, contentVersion: '2.0.0' },
    tags: [{ ...pack.tags[0], label: 'Revised Note', ruleText: 'Second version text.', cost: { kind: 'fixed', amount: 5, unit: 'BP' } }],
  })).getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 2.0.0.', { exact: true })).toBeVisible()

  await page.goto(characterUrl)
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await page.getByText('Content Packs · 1 selected', { exact: true }).click()
  await expect(pick.locator('option:checked')).toHaveText('1.0.0')
  const migration = page.getByText('Preview Pack Migration', { exact: true })
  await migration.click()
  await page.getByRole('combobox', { name: 'Current Pack Version', exact: true }).selectOption({ label: 'example.table 1.0.0' })
  await page.getByRole('combobox', { name: 'Target Pack Version', exact: true }).selectOption({ label: '2.0.0' })
  const comparison = page.getByRole('region', { name: 'example.table · 1.0.0 → 2.0.0', exact: true })
  await expect(comparison.getByText('Tag Definitions · 0 added · 1 removed · 1 changed', { exact: true })).toBeVisible()
  await comparison.getByText('Preview Skill · Example Note · Review', { exact: true }).click()
  await expect(comparison.getByText('Target rule · Second version text.', { exact: true })).toBeVisible()
  await expect(comparison.getByText('5 BP', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await migration.click()
  await expect(page.getByRole('button', { name: 'Discard Draft', exact: true })).toHaveCount(0)
  await expect(pick.locator('option:checked')).toHaveText('1.0.0')
  await skills.locator('details[id^="build-skill-"] > summary').click()
  await skills.getByRole('button', { name: 'Add Tag', exact: true }).click()
  await tags.click()
  await expect(suggestions.getByRole('option', { name: /Example Note.*Example Table Pack 1.0.0/ })).toHaveCount(1)
  await expect(suggestions.getByRole('option', { name: /^Revised Note/ })).toHaveCount(0)
  await pick.selectOption({ label: '2.0.0' })
  await page.getByRole('button', { name: 'Save Sheet', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('This character uses versions 2.0.0 and 1.0.0 of example.table')
  await migration.click()
  await expect(comparison.getByText(/Save or discard Build edits/)).toBeVisible()
  await page.getByRole('button', { name: 'Discard Draft', exact: true }).click()
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await page.getByText('Content Packs · 1 selected', { exact: true }).click()
  await migration.click()
  await page.getByRole('combobox', { name: 'Current Pack Version', exact: true }).selectOption({ label: 'example.table 1.0.0' })
  await page.getByRole('combobox', { name: 'Target Pack Version', exact: true }).selectOption({ label: '2.0.0' })

  const apply = comparison.getByRole('button', { name: 'Apply Migration', exact: true })
  await expect(apply).toBeDisabled()
  const beforeDownload = page.waitForEvent('download')
  await comparison.getByRole('button', { name: 'Download Pre-Migration Backup', exact: true }).click()
  const preMigrationBackup = await readFile(await (await beforeDownload).path())
  const archived = parseBackup(preMigrationBackup.toString())
  expect(archived.characters).toEqual(archive.characters)
  expect(archived.contentPacks).toEqual(archive.contentPacks)
  await expect(comparison.getByText('Backup download started.', { exact: true })).toBeVisible()
  await expect(apply).toBeDisabled()
  await comparison.getByText('Preview Skill · Removed Note · Missing in target', { exact: true }).click()
  await comparison.getByRole('checkbox', { name: 'Keep as manual Tag and unlink from the library', exact: true }).check()
  await expect(apply).toBeEnabled()
  page.once('dialog', (dialog) => dialog.dismiss())
  await apply.click()
  await expect(pick.locator('option:checked')).toHaveText('1.0.0')
  page.once('dialog', (dialog) => dialog.accept())
  await apply.click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
  await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('1')

  const afterDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const [migrated] = parseBackup(await readFile(await (await afterDownload).path(), 'utf8')).characters
  expect(migrated.selectedPacks).toEqual([{ ...record.selectedPacks![0], contentVersion: '2.0.0' }])
  expect(migrated.packLocks).toEqual(migrated.selectedPacks)
  expect(migrated.play).toEqual(record.play)
  const [relinked, manual] = migrated.sheet.skills[0].tags
  expect(relinked.label).toBe('Example Note')
  expect(relinked.reference?.snapshot.description).toBe('Second version text.')
  expect(manual.label).toBe('Removed Note')
  expect(manual.reference).toBeUndefined()

  const fresh = await browser.newContext({ viewport: { width: 360, height: 800 } })
  try {
    const restored = await fresh.newPage()
    await restored.goto(new URL(characterUrl).origin)
    await expect(restored.locator('.offline-status[data-state="ready"]')).toBeVisible()
    await fresh.setOffline(true)
    await restored.getByLabel('Restore from a JSON Backup').setInputFiles({
      name: 'character.json', mimeType: 'application/json', buffer: preMigrationBackup,
    })
    await expect(restored.getByText('2 pack versions will be installed.', { exact: true })).toBeVisible()
    await restored.getByRole('button', { name: 'Restore Backup', exact: true }).click()
    await restored.getByRole('link', { name: 'Pack Hero', exact: true }).click()
    await restored.getByText(/Preview Skill.*\[Example Note\]/).click()
    await expect(restored.getByText('Sample text for testing the preview.', { exact: true })).toBeVisible()
    await expect(restored.getByText('Text for the removed Tag.', { exact: true })).toBeVisible()
    await restored.getByRole('link', { name: 'Build', exact: true }).click()
    await restored.getByText('Content Packs · 1 selected', { exact: true }).click()
    const restoredPick = restored.getByRole('combobox', { name: 'Example Table Pack · example.table', exact: true })
    await expect(restoredPick.locator('option:checked')).toHaveText('1.0.0')
    const restoredSkills = restored.getByRole('region', { name: 'Skills', exact: true })
    await restoredSkills.locator('details[id^="build-skill-"] > summary').click()
    await restoredSkills.getByRole('button', { name: 'Add Tag', exact: true }).click()
    await libraryTagInput(restoredSkills).fill('Example Note')
    const restoredTags = libraryTagOptions(restoredSkills)
    await expect(restoredTags.getByRole('option', { name: /Example Note.*Example Table Pack 1.0.0/ })).toHaveCount(1)
    await expect(restoredTags.getByRole('option', { name: /Example Note.*Shared Example 1.0.0/ })).toHaveCount(1)
    await libraryTagInput(restoredSkills).press('Escape')
    await restored.getByRole('button', { name: 'Save Sheet', exact: true }).click()
    await expect(restored.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
  } finally {
    await fresh.close()
  }
})

test('a pre-migration backup from an earlier character revision cannot authorize a write', async ({ page, context }) => {
  const pack = JSON.parse(await readFile(examplePath, 'utf8'))
  const { packId, contentVersion, rulesRevision } = pack.manifest
  const backup = createBackup([{
    id: '50a5f8d3-bb58-4ba7-ba55-823057d92c82', name: 'Concurrent Hero', revision: 1,
    createdAt: '2026-11-27T01:00:00.000Z', updatedAt: '2026-11-28T01:00:00.000Z',
    selectedPacks: [{ packId, contentVersion, rulesRevision }],
  }], [pack])

  await page.goto('/')
  await page.getByLabel('Restore from a JSON Backup').setInputFiles({
    name: 'character.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Restore Backup', exact: true }).click()
  await page.getByRole('link', { name: 'Concurrent Hero', exact: true }).click()
  const playUrl = page.url()
  await page.goto('/#/system/packs')
  await (await preview(page, { ...pack, manifest: { ...pack.manifest, contentVersion: '2.0.0' } }))
    .getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 2.0.0.', { exact: true })).toBeVisible()

  await page.goto(playUrl)
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await page.getByText('Content Packs · 1 selected', { exact: true }).click()
  await page.getByText('Preview Pack Migration', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Current Pack Version', exact: true }).selectOption({ label: 'example.table 1.0.0' })
  await page.getByRole('combobox', { name: 'Target Pack Version', exact: true }).selectOption({ label: '2.0.0' })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download Pre-Migration Backup', exact: true }).click()
  await download

  const other = await context.newPage()
  await other.goto(playUrl)
  await other.getByRole('button', { name: 'Increase Action Points', exact: true }).click()
  await expect(other.getByLabel('Action Points', { exact: true })).toHaveValue('1')

  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Apply Migration', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('This character changed in another tab.')
  await page.getByRole('button', { name: 'Discard Draft', exact: true }).click()
  await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('1')
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await page.getByText('Content Packs · 1 selected', { exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Example Table Pack · example.table', exact: true })
    .locator('option:checked')).toHaveText('1.0.0')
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
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await context.setOffline(true)
  await page.getByLabel('Restore from a JSON Backup').setInputFiles({
    name: 'character.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await expect(page.getByText('2 pack versions will be installed.', { exact: true })).toBeVisible()
  const restore = page.getByRole('button', { name: 'Restore Backup', exact: true })
  await expect(restore).toBeEnabled()

  const other = await context.newPage()
  await other.goto(new URL('/#/system/packs', page.url()).href)
  const conflicting = { ...shared, tags: [{ ...shared.tags[0], ruleText: 'Competing version content.' }] }
  await (await preview(other, conflicting)).getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(other.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()

  await restore.click()
  await expect(page.getByRole('alert')).toContainText('Different content is already installed for example.table@1.0.0.')
  await expect(restore).toBeDisabled()
  await expect(page.getByRole('link', { name: 'Blocked Hero', exact: true })).toHaveCount(0)
  await other.reload()
  await expect(other.getByRole('button', { name: 'Review Example Table Pack 1.0.0', exact: true })).toBeVisible()
  await expect(other.getByRole('button', { name: 'Review Dependent Example 1.0.0', exact: true })).toHaveCount(0)
})

test('uninstall protects exact dependencies and saved custom sheets offline', async ({ page, context }) => {
  const pack = JSON.parse(await readFile(examplePath, 'utf8'))
  const { manifest } = pack
  await page.goto('/#/system/packs')
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await context.setOffline(true)
  const customPack = {
    ...pack, schemaVersion: 2,
    sheetTypes: [{ id: 'ally', name: 'Ally', plural: 'Allies', base: 'character' }],
  }
  const source = await preview(page, customPack)
  await source.getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()
  const dependent = await preview(page, { ...pack, manifest: {
    ...manifest, packId: 'example.dependent', displayName: 'Dependent Example',
    dependencies: [{ packId: manifest.packId, contentVersion: manifest.contentVersion }],
  } })
  await dependent.getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Dependent Example 1.0.0.')).toBeVisible()

  await page.getByRole('link', { name: 'MUTTS Companion', exact: true }).click()
  await page.getByRole('link', { name: 'Allies', exact: true }).click()
  await page.getByLabel('Ally Name', { exact: true }).fill('Pinned Ally')
  await page.getByRole('button', { name: 'Create Ally', exact: true }).click()
  await page.getByRole('button', { name: 'Save Sheet', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Build', exact: true })).toBeVisible()
  await page.goto('/#/system/packs')
  const remove = page.getByRole('button', { name: 'Uninstall Example Table Pack 1.0.0', exact: true })
  const confirm = page.getByRole('button', { name: 'Confirm Uninstall', exact: true })
  await remove.click()
  await confirm.click()
  await expect(page.getByRole('alert')).toContainText('Pack · Dependent Example 1.0.0')
  await expect(page.getByRole('alert')).toContainText('Sheet · Pinned Ally')
  await remove.click()
  await expect(confirm).toHaveCount(0)
  await page.getByRole('button', { name: 'Uninstall Dependent Example 1.0.0', exact: true }).click()
  await confirm.click()
  await expect(page.getByText('Uninstalled Dependent Example 1.0.0.')).toBeVisible()

  await remove.click()
  await confirm.click()
  await expect(page.getByRole('alert')).toContainText('Sheet · Pinned Ally')
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  await expect(remove).toBeVisible()
  await expect(page.getByRole('button', { name: 'Uninstall Dependent Example 1.0.0' })).toHaveCount(0)
})
