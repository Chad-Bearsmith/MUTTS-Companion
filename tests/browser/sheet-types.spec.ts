import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('Enemy rules and versioned Content Pack sheet types survive offline play, conversion, and backup', async ({ page, context, browser }) => {
  await page.goto('/')
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await context.setOffline(true)
  const libraries = page.getByRole('navigation', { name: 'Sheet libraries' })
  for (const [tab, type] of [['Characters', 'Character'], ['Enemies', 'Enemy']]) {
    const link = libraries.getByRole('link', { name: tab, exact: true })
    await link.click()
    await expect(link).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { level: 1, name: 'Your Library', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: tab, exact: true })).toHaveCount(0)
    const library = await page.getByRole('region', { name: 'Your Library' }).boundingBox()
    const create = await page.getByRole('region', { name: `New ${type}` }).boundingBox()
    expect(library!.y + library!.height).toBeLessThan(create!.y)
  }
  const footer = page.getByRole('navigation', { name: 'Reference' })
  await expect(footer.getByRole('link', { name: 'Companion: Rules & Help', exact: true })).toHaveAttribute('href', '#/help')
  await expect(footer.getByRole('link', { name: 'Companion: Library & Content', exact: true })).toHaveAttribute('href', '#/system')
  await expect(footer.getByRole('link', { name: 'MUTTS - Modular Universal Tag-based Tabletop System', exact: true }))
    .toHaveAttribute('href', 'https://docs.google.com/document/d/1-6kdlDALGNzKrOguzxKeVZMQhvBGUXS4QPWreO-lFTw/edit?usp=sharing')
  const footerRow = page.getByRole('group', { name: 'Reference links and storage information' })
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const footerLayout = await footerRow.evaluate((row) => {
      const items = Array.from(row.querySelectorAll('a, p'))
      const centers = items.map((item) => {
        const { top, height } = item.getBoundingClientRect()
        return Math.round(top + height / 2)
      })
      row.scrollLeft = row.scrollWidth
      const note = items.at(-1)?.getBoundingClientRect()
      return {
        lines: new Set(centers).size,
        pageWidth: document.documentElement.scrollWidth,
        footerScroll: row.scrollLeft,
        noteRight: note?.right,
      }
    })
    expect(footerLayout.lines).toBe(1)
    expect(footerLayout.pageWidth).toBe(width)
    expect(footerLayout.noteRight).toBeLessThanOrEqual(width)
    if (width === 320) expect(footerLayout.footerScroll).toBeGreaterThan(0)
    else expect(footerLayout.footerScroll).toBe(0)
  }
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByLabel('Enemy Name', { exact: true }).fill('Watcher')
  await page.getByRole('button', { name: 'Create Enemy', exact: true }).click()
  await page.getByLabel('Enemy Threat').selectOption('Elite')
  await expect(page.getByText(/Universal Skills · 0 \/ 125 BP/)).toBeVisible()
  await page.getByLabel('Enemy Tier').selectOption('Heroic')
  await expect(page.getByText(/rulebook leaves this tier/)).toBeVisible()
  await page.getByLabel('Enemy Tier').selectOption('Basic')
  await page.getByRole('group', { name: 'Health', exact: true }).getByLabel('Build Points', { exact: true }).fill('60')
  await page.getByRole('group', { name: 'Stamina', exact: true }).getByLabel('Build Points', { exact: true }).fill('65')
  await page.getByRole('button', { name: 'Save Sheet', exact: true }).click()
  await expect(page.getByText('Defeat Threshold 180', { exact: true })).toBeVisible()
  await expect(page.getByText('Basic Elite · Enemy', { exact: true })).toBeVisible()
  const damage = page.getByLabel('Damage Value', { exact: true })
  await damage.fill('16')
  await damage.press('Enter')
  await page.getByRole('checkbox', { name: 'Defeated', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Decrease Damage Value', exact: true })).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: 'Defeated', exact: true })).toBeDisabled()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Decrease Damage Value', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'End Scene/Combat', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm End Scene/Combat', exact: true }).click()
  await page.getByRole('button', { name: 'Decrease Damage Value', exact: true }).click()
  await expect(damage).toHaveValue('15')
  const defeated = page.getByRole('checkbox', { name: 'Defeated', exact: true })
  await expect(defeated).toBeChecked()
  await defeated.click()
  await expect(defeated).not.toBeChecked()

  await page.getByRole('link', { name: 'Companion: Library & Content', exact: true }).click()
  await page.getByRole('link', { name: 'Content Packs', exact: true }).click()
  const example = JSON.parse(await readFile(new URL('../../data/examples/content-pack.json', import.meta.url), 'utf8'))
  const definition = { id: 'ally', name: 'Ally', plural: 'Allies', base: 'enemy' }
  const pack = { ...example, schemaVersion: 2, tags: [], conditions: [], sheetTypes: [definition] }
  await page.getByLabel('Content Pack File').setInputFiles({ name: 'allies.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) })
  await expect(page.getByText('Allies · Enemy rules', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Install Pack', exact: true }).click()
  await expect(page.getByText('Installed Example Table Pack 1.0.0.', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'MUTTS Companion', exact: true }).click()
  await libraries.getByRole('link', { name: 'Allies', exact: true }).click()
  await page.getByLabel('Ally Name').fill('Helper')
  await page.getByRole('button', { name: 'Create Ally', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Enemy Profile', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Save Sheet', exact: true }).click()
  await page.getByRole('link', { name: '← Allies', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Helper', exact: true })).toBeVisible()

  await libraries.getByRole('link', { name: 'Enemies', exact: true }).click()
  await page.getByRole('link', { name: 'Watcher', exact: true }).click()
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  const settings = page.getByRole('region', { name: 'Settings', exact: true })
  await expect(settings.locator('details > summary')).toHaveText(['Content Packs', 'Optional Overrides'])
  await settings.getByLabel('Sheet Type').selectOption({ label: 'Ally · example.table 1.0.0' })
  await page.getByRole('button', { name: 'Save Sheet', exact: true }).click()
  await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('15')
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const backup = await readFile(await (await file).path())
  const fresh = await browser.newContext()
  try {
    const restored = await fresh.newPage()
    await restored.goto(new URL(page.url()).origin)
    await expect(restored.locator('.offline-status[data-state="ready"]')).toBeVisible()
    await fresh.setOffline(true)
    await restored.getByLabel('Restore from a JSON Backup').setInputFiles({ name: 'watcher.json', mimeType: 'application/json', buffer: backup })
    await restored.getByRole('button', { name: 'Restore Backup', exact: true }).click()
    await restored.getByRole('link', { name: 'Allies', exact: true }).click()
    await restored.getByRole('link', { name: 'Watcher', exact: true }).click()
    await expect(restored.getByLabel('Damage Value', { exact: true })).toHaveValue('15')
    await expect(restored.getByText('Basic Elite · Enemy', { exact: true })).toBeVisible()
    await restored.getByRole('link', { name: 'Build', exact: true }).click()
    await restored.getByLabel('Sheet Type').selectOption({ label: 'Character' })
    await restored.getByRole('button', { name: 'Save Sheet', exact: true }).click()
    await expect(restored.getByLabel('Damage Value', { exact: true })).toHaveValue('15')
    await restored.getByRole('link', { name: '← Characters', exact: true }).click()
    await expect(restored.getByRole('link', { name: 'Watcher', exact: true })).toBeVisible()
  } finally {
    await fresh.close()
  }
})
