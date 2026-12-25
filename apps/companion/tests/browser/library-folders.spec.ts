import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

async function makeSheet(page: Page, name: string, type = 'Character') {
  await page.getByRole('heading', { name: 'Sheet Library' }).waitFor()
  const newSheet = page.getByRole('button', { name: 'New', exact: true })
  if (await newSheet.isVisible()) await newSheet.click()
  await page.getByLabel(`${type} Name`, { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('link', { name: type === 'Enemy' ? '← Enemies' : '← Characters', exact: true }).click()
}

async function newFolder(page: Page, name: string, parent?: string) {
  if (parent) {
    await page.getByRole('button', { name: `Actions for ${parent}`, exact: true }).click()
    await page.getByRole('group', { name: `Actions for ${parent}`, exact: true })
      .getByRole('button', { name: 'New Folder', exact: true }).click()
  } else await page.getByRole('button', { name: 'New Folder', exact: true }).click()
  await page.getByLabel('Folder Name', { exact: true }).fill(name)
  await page.getByRole('form', {name:'New Folder', exact:true}).getByRole('button', {name:'Create', exact:true}).click()
  await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
}

test('library folders organize with touch and keyboard, restore offline, and confirm both kinds of deletion', async ({ page, context, browser }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await makeSheet(page, 'Scout')
  await makeSheet(page, 'Guard')
  await newFolder(page, 'Campaign')
  await newFolder(page, 'Chapter', 'Campaign')
  await newFolder(page, 'Empty')
  const library = page.getByRole('region', { name: 'Your Library' })
  const outline = library.locator('.library-outline')
  await expect(outline).toHaveCSS('border-top-width', '0px')
  for (const kind of ['sheet', 'folder']) {
    await expect(outline.locator(`.library-row[data-kind=${kind}]`).first()).toHaveCSS('border-width', '1px')
  }
  const outlineBox = (await outline.boundingBox())!
  for (const name of ['New Folder', 'Organize']) {
    expect((await library.getByRole('button', { name, exact: true }).boundingBox())!.y).toBeLessThan(outlineBox.y)
  }
  async function assertPromptToggle(button: Locator, title: string) {
    const prompt = library.getByRole('form', { name: title, exact: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await expect(prompt.getByRole('button')).toHaveText(title === 'New Folder' ? ['Create', 'Cancel'] : ['Cancel', `Confirm ${title}`])
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await expect(prompt).toHaveCount(0)
  }
  await assertPromptToggle(library.getByRole('button', { name: 'New Folder', exact: true }), 'New Folder')

  async function assertMenuRow(name: string, labels: string[]) {
    const menu = library.getByRole('group', { name: `Actions for ${name}`, exact: true })
    const buttons = menu.getByRole('button')
    await expect(buttons).toHaveText(labels)
    const geometry = await buttons.evaluateAll((buttons) => buttons.map((button) => {
      const range = document.createRange()
      range.selectNodeContents(button.querySelector('span') ?? button)
      const { top, left, right, height } = button.getBoundingClientRect()
      return { top, left, right, height, lines: range.getClientRects().length, width: button.clientWidth,
        labelWidth: range.getBoundingClientRect().width }
    }))
    expect(new Set(geometry.map(({ top }) => top)).size).toBe(1)
    if (labels.length === 3) {
      for (const [index, button] of geometry.entries()) {
        expect(button.height).toBeGreaterThanOrEqual(44)
        if (index > 0) expect(button.left - geometry[index - 1].right).toBeCloseTo(6)
      }
    }
    for (const button of geometry) {
      expect(button.lines).toBe(1)
      expect(button.labelWidth).toBeLessThanOrEqual(button.width)
    }
  }
  const campaignActions = library.getByRole('button', { name: 'Actions for Campaign', exact: true })
  await campaignActions.click()
  await assertMenuRow('Campaign', ['New Folder', 'Rename', 'Delete Folder'])
  const campaignMenu = library.getByRole('group', { name: 'Actions for Campaign', exact: true })
  for (const [label, title] of [['New Folder', 'New Folder'], ['Rename', 'Rename Folder'], ['Delete Folder', 'Delete Folder']]) {
    await assertPromptToggle(campaignMenu.getByRole('button', { name: label, exact: true }), title)
  }
  await expect(campaignActions).toHaveAttribute('aria-expanded', 'true')
  await campaignActions.click()
  const rowColors = await library.locator('.library-row').evaluateAll((rows) => {
    const backgrounds = new Map(rows.map((row) => [
      row.getAttribute('data-kind') + (row.hasAttribute('data-nested') ? ' nested' : ''),
      getComputedStyle(row).backgroundColor,
    ]))
    return [...backgrounds.values()]
  })
  expect(new Set(rowColors).size).toBe(2)
  await library.getByRole('button', { name: 'Organize' }).click()

  // A finger drag places a sheet inside a folder at portrait width.
  await library.getByRole('button', { name: 'Drag Scout', exact: true }).scrollIntoViewIfNeeded()
  const start = (await library.getByRole('button', { name: 'Drag Scout', exact: true }).boundingBox())!
  const end = (await library.getByRole('button', { name: 'Chapter', exact: true }).boundingBox())!
  const cdp = await context.newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x + 20, y: start.y + 20 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: end.x + 35, y: end.y + end.height / 2 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const chapter = library.getByRole('list', { name: 'Contents of Chapter', exact: true })
  await expect(chapter.getByText('Scout', { exact: true })).toBeVisible()
  await library.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(chapter.getByRole('link', { name: 'Scout' })).toHaveCount(0)

  await library.getByRole('button', { name: 'Organize' }).click()
  await library.getByRole('button', { name: 'Drag Scout', exact: true }).press('Enter')
  await library.getByRole('combobox', { name: 'Destination', exact: true }).selectOption({ label: 'Campaign / Chapter' })
  await library.getByRole('button', { name: 'Place inside', exact: true }).click()
  await library.getByRole('button', { name: 'Drag Chapter', exact: true }).press('Space')
  await expect(library.getByRole('combobox', { name: 'Destination', exact: true }).getByRole('option', { name: /Scout$/ })).toHaveCount(0)
  await library.getByRole('combobox', { name: 'Destination', exact: true }).selectOption({ label: 'Empty' })
  await library.getByRole('button', { name: 'Place inside', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeHidden()
  await expect(page.getByLabel('Import Sheets & Library', { exact: true })).toBeHidden()
  await library.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(chapter.getByRole('link', { name: 'Scout' })).toBeVisible()
  const campaign = library.getByRole('list', { name: 'Contents of Campaign', exact: true })
  await expect(campaign.getByRole('button', { name: 'Chapter', exact: true })).toHaveCount(0)
  const empty = library.getByRole('list', { name: 'Contents of Empty', exact: true })
  await expect(empty.getByRole('button', { name: 'Chapter', exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Enemies', exact: true }).click()
  await expect(library.getByRole('button', { name: 'Empty', exact: true })).toHaveCount(0)
  await makeSheet(page, 'Sentry', 'Enemy')
  await newFolder(page, 'Enemy Folder')
  await page.getByRole('link', { name: 'Characters', exact: true }).click()
  await expect(chapter.getByRole('link', { name: 'Scout' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export Library', exact: true }).click()
  await page.getByRole('dialog',{name:'Export Library'}).getByRole('button',{name:'Export Library'}).click()
  const file = await readFile(await (await download).path())
  const clean = await browser.newContext()
  try {
    const restored = await clean.newPage()
    await restored.goto(new URL(page.url()).origin)
    await expect(restored.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
    await clean.setOffline(true)
    await restored.getByLabel('Import Sheets & Library', { exact: true }).setInputFiles({ name: 'tree.json', mimeType: 'application/json', buffer: file })
    await restored.getByRole('button', { name: 'Restore Backup', exact: true }).click()
    await expect(restored.getByRole('button', { name: 'Empty', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await restored.getByRole('button', { name: 'Empty', exact: true }).click()
    await restored.getByRole('button', { name: 'Chapter', exact: true }).click()
    await expect(restored.getByRole('list', { name: 'Contents of Chapter' }).getByRole('link', { name: 'Scout' })).toBeVisible()
    await restored.getByRole('link', { name: 'Enemies', exact: true }).click()
    await expect(restored.getByRole('button', { name: 'Enemy Folder', exact: true })).toBeVisible()
  } finally {
    await clean.close()
  }

  await library.getByRole('button', { name: 'Actions for Empty' }).click()
  await library.getByRole('button', { name: 'Delete Folder', exact: true }).click()
  await library.getByRole('button', { name: 'Confirm Delete Folder', exact: true }).click()
  await expect(chapter.getByRole('link', { name: 'Scout' })).toBeVisible()
  await expect(library.getByRole('button', { name: 'Empty', exact: true })).toHaveCount(0)

  await chapter.getByRole('button', { name: 'Actions for Scout' }).click()
  await assertMenuRow('Scout', ['Export', 'Duplicate', 'Delete'])
  const scoutMenu = library.getByRole('group', { name: 'Actions for Scout', exact: true })
  const exportFile = page.waitForEvent('download')
  await scoutMenu.getByRole('button', { name: 'Export', exact: true }).click()
  const backup = JSON.parse(await readFile(await (await exportFile).path(), 'utf8'))
  expect(backup.characters.map((sheet: { name: string }) => sheet.name)).toEqual(['Scout'])
  await scoutMenu.getByRole('button', { name: 'Duplicate', exact: true }).click()
  await scoutMenu.getByRole('button', { name: 'Confirm Duplication' }).click()
  await expect(page.getByRole('heading', { name: 'Scout (copy)', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '← Characters', exact: true }).click()
  await library.getByRole('button', { name: 'Actions for Scout (copy)', exact: true }).click()
  const copyMenu = library.getByRole('group', { name: 'Actions for Scout (copy)', exact: true })
  await copyMenu.getByRole('button', { name: 'Delete', exact: true }).click()
  await copyMenu.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(library.getByRole('link', { name: 'Scout (copy)', exact: true })).toBeVisible()
  await copyMenu.getByRole('button', { name: 'Delete', exact: true }).click()
  await copyMenu.getByRole('button', { name: 'Confirm Deletion' }).click()
  await expect(library.getByRole('link', { name: 'Scout (copy)', exact: true })).toHaveCount(0)
  await library.getByRole('button', { name: 'Organize' }).click()
  await library.getByRole('button', { name: 'Drag Scout', exact: true }).press('Enter')
  await library.getByRole('button', { name: 'Move to top level', exact: true }).click()
  await library.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(chapter.getByRole('link', { name: 'Scout' })).toHaveCount(0)
  await expect(library.getByRole('link', { name: 'Scout' })).toBeVisible()

  await library.getByRole('button', { name: 'Organize' }).click()
  await library.getByRole('button', { name: 'Drag Guard', exact: true }).press('Enter')
  await library.getByRole('combobox', { name: 'Destination', exact: true }).selectOption({ label: 'Chapter' })
  await library.getByRole('button', { name: 'Place inside', exact: true }).click()
  await library.getByRole('button', { name: 'Done', exact: true }).click()
  await chapter.getByRole('link', { name: 'Guard' }).waitFor()
  await library.getByRole('button', { name: 'Actions for Chapter' }).click()
  const chapterMenu = library.getByRole('group', { name: 'Actions for Chapter', exact: true })
  await chapterMenu.getByRole('button', { name: 'Delete Folder', exact: true }).click()
  await expect(chapterMenu.getByLabel('Folder contents')).toHaveValue('keep')
  await chapterMenu.getByLabel('Folder contents').focus()
  await chapterMenu.getByLabel('Folder contents').selectOption('delete')
  await expect(chapterMenu.getByLabel('Folder contents')).toBeFocused()
  const confirm = chapterMenu.getByRole('form', { name: 'Delete Folder & Contents', exact: true })
  await expect(chapter.getByRole('link', { name: 'Guard' })).toBeVisible()
  await expect(confirm).toContainText('1 sheet')
  await confirm.getByRole('button', { name: 'Confirm Delete Folder & Contents', exact: true }).click()
  await expect(library.getByRole('link', { name: 'Guard' })).toHaveCount(0)
  await expect(library.getByRole('link', { name: 'Scout' })).toBeVisible()
})

test('New Folder opens above search and Sort A–Z stages the entire tab offline', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await makeSheet(page, 'Alpha')
  await makeSheet(page, 'Zulu')
  await newFolder(page, 'Bestiary')
  await newFolder(page, 'Room 10', 'Bestiary')
  await newFolder(page, 'Room 2', 'Bestiary')
  await newFolder(page, 'Den', 'Room 10')
  await newFolder(page, 'Cub', 'Den')
  const library = page.getByRole('region', { name: 'Your Library' })
  await library.getByRole('button', { name: 'New Folder', exact: true }).click()
  const prompt = library.getByRole('form', { name: 'New Folder' })
  await expect(prompt.getByLabel('Folder Name')).toBeFocused()
  const box = (await prompt.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual((await library.locator('.collection-head').boundingBox())!.y)
  expect(box.y + box.height).toBeLessThanOrEqual((await library.getByRole('searchbox').boundingBox())!.y)
  await prompt.getByRole('button', { name: 'Cancel' }).click()
  await expect(library.getByRole('button', { name: 'New Folder', exact: true })).toBeFocused()
  await library.getByRole('button', { name: 'Bestiary', exact: true }).click()
  const order = library.locator('.library-outline > ul > li > .library-row .library-item')
  await expect(order).toHaveText([/Bestiary/, /Zulu/, /Alpha/])
  const organize = library.getByRole('button', { name: 'Organize', exact: true })
  const sort = library.getByRole('button', { name: 'Sort A–Z', exact: true })
  await organize.click()
  await sort.click()
  await expect(order).toHaveText([/Bestiary/, /Alpha/, /Zulu/])
  await library.getByRole('button', { name: 'Cancel' }).click()
  await expect(order).toHaveText([/Bestiary/, /Zulu/, /Alpha/])
  await organize.click()
  await sort.click()
  await library.getByRole('button', { name: 'Done' }).click()
  await expect(organize).toBeVisible()
  await page.reload()
  await expect(order).toHaveText([/Bestiary/, /Alpha/, /Zulu/])
  await library.getByRole('button', { name: 'Bestiary', exact: true }).click()
  await expect(library.getByRole('list', { name: 'Contents of Bestiary' }).locator('.library-item b')).toHaveText(['Room 2', 'Room 10'])
  const room = library.getByRole('button', { name: 'Room 10', exact: true })
  await expect(room).toHaveAttribute('aria-expanded', 'false')
  await room.click()
  await expect(library.getByRole('button', { name: 'Den', exact: true })).toHaveAttribute('aria-expanded', 'false')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
