import { openSheetActions, waitForBuildSave } from './sheet-actions'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { parseBackup } from '@mutts/core/domain/backup'
import type { CharacterBackup } from '@mutts/core/domain/backup'

async function create(page: Page, name: string) {
  await page.getByRole('heading', { name: 'Sheet Library' }).waitFor()
  const newSheet = page.getByRole('button', { name: 'New', exact: true })
  if (await newSheet.isVisible()) await newSheet.click()
  const createButton = page.getByRole('button', { name: 'Create', exact: true })
  await expect(createButton).toBeVisible()
  await page.getByRole('textbox', { name: 'Character Name' }).fill(name)
  await createButton.click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Combat', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
}

async function library(page: Page) {
  await page.getByRole('link', { name: '← Characters', exact: true }).click()
}

async function download(page: Page, label: string) {
  if (label === 'Export') await openSheetActions(page)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: label, exact: true }).click()
  if (label==='Export Library') await page.getByRole('dialog',{name:label}).getByRole('button',{name:label}).click()
  return parseBackup(await readFile(await (await pending).path(), 'utf8'))
}

async function select(page: Page, backup: CharacterBackup | string) {
  const buffer = Buffer.from(typeof backup === 'string' ? backup : JSON.stringify(backup))
  await page.getByLabel('Import Sheets & Library', { exact: true }).setInputFiles({
    name: 'mutts-backup.json',
    mimeType: 'application/json',
    buffer,
  })
}

async function readyOffline(page: Page, context: BrowserContext, url: string) {
  await page.goto(url)
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
}

test('exports an individual character and restores the full library offline into a clean profile', async ({ page, context, browser }) => {
  await readyOffline(page, context, '/')
  await create(page, 'Élan')
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  const numbering = page.getByRole('checkbox', { name: 'Append Incrementing Number' })
  const linked = page.getByRole('checkbox', { name: 'Link Actor Data' })
  await expect(numbering).not.toBeChecked()
  await expect(linked).toBeChecked()
  await numbering.check()
  await linked.uncheck()
  await numbering.uncheck()
  await expect(linked).not.toBeChecked()
  await numbering.check()
  await expect(numbering).toBeChecked()
  await page.getByRole('group', { name: 'Health', exact: true }).getByRole('spinbutton', { name: 'Build Points', exact: true }).fill('80')
  await waitForBuildSave(page)
  await page.getByRole('link', { name: 'Combat', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
  const single = await download(page, 'Export')
  expect(single.characters.map(({ name }) => name)).toEqual(['Élan'])
  expect(single.characters[0].sheet.health.buildPoints).toBe(80)
  expect(single.characters[0].sheet.foundryToken).toEqual({ actorLink:false, appendNumber:true })
  await library(page)
  await create(page, 'Rowan')
  await library(page)
  const full = await download(page, 'Export Library')
  expect(full.characters).toHaveLength(2)

  const fresh = await browser.newContext({ viewport: { width: 360, height: 800 } })
  try {
    const restore = await fresh.newPage()
    await readyOffline(restore, fresh, new URL(page.url()).origin)
    const picker = restore.locator('input#backup-file')
    await expect(picker).toHaveAccessibleDescription('No File Chosen')
    await select(restore, full)
    await expect(picker).toHaveAccessibleDescription('mutts-backup.json')
    await expect(restore.getByRole('heading', { name: 'Import Sheets & Library' })).toBeVisible()
    expect(await restore.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await expect(restore.getByRole('link', { name: 'Élan' })).toHaveCount(0)
    await restore.getByRole('button', { name: 'Restore Backup', exact: true }).click()
    await expect(restore.getByRole('status').filter({ hasText: 'Restored 2 sheets.' })).toBeVisible()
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
  const copyName = page.getByLabel('Restored copy name')
  await expect(copyName).toHaveValue('Imported name (restored copy)')
  await copyName.fill('')
  await expect(page.getByRole('button', { name: 'Restore Backup', exact: true })).toBeDisabled()
  await copyName.fill('Imported copy from Saturday')
  await page.getByRole('button', { name: 'Restore Backup', exact: true }).click()
  await expect(page.getByText('Restored 1 sheet.', { exact: true })).toBeVisible()
  const copy = await download(page, 'Export Library')
  expect(copy.characters).toHaveLength(2)
  expect(copy.characters.find(({ name }) => name === 'Imported copy from Saturday')?.id).not.toBe(backup.characters[0].id)

  await select(page, backup)
  const before = await download(page, 'Export Saved Version of Saved name')
  expect(before.characters[0].name).toBe('Saved name')
  await page.getByRole('checkbox', { name: 'Replace saved character Saved name' }).check()
  await page.getByRole('button', { name: 'Restore & Replace Selected' }).click()
  await expect(page.getByRole('link', { name: 'Imported name', exact: true })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Imported copy from Saturday', exact: true })).toHaveCount(1)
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
  await otherTab.locator('.identity-rename').click()
  await otherTab.getByRole('textbox', { name: 'Character Name' }).fill('Newer saved name')
  await otherTab.getByLabel('Character Name').press('Enter')
  await expect(otherTab.getByRole('heading', { name: 'Newer saved name' })).toBeVisible()

  await page.getByRole('button', { name: 'Restore & Replace Selected' }).click()
  await expect(page.getByRole('alert')).toContainText('library changed after preview')
  await expect(page.getByRole('checkbox', { name: 'Replace saved character Newer saved name' })).not.toBeChecked()
  await page.getByRole('button',{name:'Cancel',exact:true}).click()
  const result = await download(page, 'Export Library')
  expect(result.characters.map(({ name }) => name)).toEqual(['Newer saved name'])
})

test('a backup with unsupported sheet types leaves the library intact', async ({ page, context }) => {
  const file = await readFile('tests/fixtures/backups/v18-ally.json', 'utf8')
  await readyOffline(page, context, '/')
  await select(page, file)
  await expect(page.getByRole('alert')).toContainText('custom sheet types')
  await expect(page.getByRole('button', { name: 'Restore Backup', exact: true })).toHaveCount(0)
})

test('an older backup restores its sheets offline without installing its bundled definitions', async ({ page, context }) => {
  await readyOffline(page, context, '/')
  await create(page, 'Scout')
  const original = await download(page, 'Export')
  await library(page)
  const pack = JSON.parse(await readFile('../../packages/core/tests/fixtures/content-pack.json', 'utf8'))
  const { packId, contentVersion, rulesRevision } = pack.manifest
  const pin = { packId, contentVersion, rulesRevision }
  const record = structuredClone(original.characters[0])
  record.id = '46ae4173-cb8b-46df-9b5d-f985fa8c5f72'
  record.name = 'Earlier sheet'
  record.selectedPacks = [pin]
  record.packLocks = [pin]
  record.sheet.skills.push({
    id: '43596654-dae7-4cb3-937e-c06525f447ce', name: 'Fieldcraft', description: '', function: 'Expertise',
    total: 40, buildPoints: 40, tags: [{
      id: '204b6e33-b03f-4505-95a3-364f4514ca7b', label: 'Field notes', category: 'Unique', variables: [],
      reference: { ...pin, definitionId: pack.tags[0].id, snapshot: {
        label: pack.tags[0].label, description: 'A saved rule.', section: 'Notes', printedCost: '0 BP', attribution: 'Table',
      } },
    }],
  })
  await select(page, { ...original, contentPacks: [pack], characters: [record] })
  await page.getByRole('button', { name: 'Restore Backup', exact: true }).click()
  await page.getByRole('link', { name: record.name, exact: true }).click()
  await page.getByRole('link', { name: 'Expertise', exact: true }).click()
  await page.locator('.skill-card .sheet-item > summary').click()
  await expect(page.locator('.tag-chips').getByText('[Field notes]', { exact: true })).toBeVisible()
  await expect(page.getByText('A saved rule.', { exact: true })).toHaveCount(0)
  const exported = await download(page, 'Export')
  expect(exported.characters[0].sheet).toEqual(record.sheet)
  expect(exported.characters[0].selectedPacks).toBeUndefined()
  expect(exported.contentPacks).toBeUndefined()
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  await expect(page.getByText('Content Packs', { exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'Reference', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Reference' }).getByRole('link')).toHaveText(['Tag Library', 'Banes & Boons', 'Changelog'])
})

test('only selected sheets and their folder paths round trip, including empty folders',async ({page})=>{
  await page.goto('/')
  const {createBackup}=await import('@mutts/core/domain/backup')
  const now=new Date().toISOString()
  const [parent,child,empty,skip]=Array.from({length:4},()=>crypto.randomUUID())
  const data=createBackup(['Élan [E Rank]','Skip Me'].map(name=>({
    id:crypto.randomUUID(),name,revision:1,createdAt:now,updatedAt:now,placement:{folderId:child,order:0},
  })),undefined,[parent,child,empty,skip].map((id,order)=>({
    id,tab:'character',name:['Company','Guard','Reserved','Unused'][order],order,folderId:order===1?parent:null,
  })))
  const dialog=page.getByRole('dialog')
  const check=(name:string)=>dialog.getByRole('checkbox',{name,exact:true})
  await select(page,data)
  await check('Select All').uncheck()
  await dialog.getByRole('searchbox').fill('Élan')
  await check('Select Matches').check()
  await dialog.getByRole('searchbox').clear()
  await check('Reserved').check()
  await dialog.getByRole('button',{name:'Restore Backup'}).click()
  await expect(page.getByRole('status').filter({hasText:'Restored 1 sheet.'})).toBeVisible()
  const all=await download(page,'Export Library')
  expect(all.characters.map(c=>c.name)).toEqual(['Élan [E Rank]'])
  expect(all.folders?.map(f=>f.name).sort()).toEqual(['Company','Guard','Reserved'])
  await page.getByRole('button',{name:'Export Library',exact:true}).click()
  await check('Reserved').uncheck()
  const pending=page.waitForEvent('download')
  await dialog.getByRole('button',{name:'Export Library'}).click()
  const file=await pending
  expect(file.suggestedFilename()).toBe('Élan [E Rank].json')
  expect(parseBackup(await readFile(await file.path(),'utf8')).folders?.map(f=>f.name).sort()).toEqual(['Company','Guard'])
})
