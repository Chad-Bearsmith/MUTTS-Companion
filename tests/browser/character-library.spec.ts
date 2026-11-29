import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function create(page: Page, name: string) {
  const createButton = page.getByRole('button', { name: 'Create Character' })
  await expect(createButton).toBeVisible()
  await page.getByRole('textbox', { name: 'Character Name' }).fill(name)
  await createButton.click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

async function rename(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Character Name' }).fill(name)
  await page.getByRole('button', { name: 'Save Sheet' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
}

test('reopens two renamed characters after an offline reload', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await create(page, 'Rowan')
  await rename(page, 'Rowan Vale')
  const rowanUrl = page.url()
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
  await staleTab.getByRole('textbox', { name: 'Character Name' }).fill('Rowan Moss')
  await staleTab.getByRole('button', { name: 'Save Sheet' }).click()
  await expect(staleTab.getByRole('alert')).toContainText('changed in another tab')
  await expect(staleTab.getByRole('textbox', { name: 'Character Name' })).toHaveValue('Rowan Moss')
  await expect(staleTab.getByRole('button', { name: 'Save Sheet' })).toBeDisabled()
  await staleTab.getByRole('button', { name: 'Discard Draft' }).click()
  await expect(staleTab.getByRole('heading', { name: 'Rowan Vale', exact: true })).toBeVisible()
  await staleTab.getByRole('link', { name: 'Build', exact: true }).click()
  await rename(staleTab, 'Rowan Moss')
})

test('Build calculates a sheet for offline Play and allows a confirmed duplicate deletion', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('.offline-status[data-state="ready"]')).toBeVisible()
  await create(page, 'Ilex')
  await page.getByRole('group', { name: 'Health', exact: true }).getByRole('spinbutton', { name: 'Build Points', exact: true }).fill('150')
  const discardPrompt = page.waitForEvent('dialog')
  await page.evaluate(() => window.history.back())
  const dialog = await discardPrompt
  expect(dialog.message()).toContain('Discard unsaved changes')
  await dialog.dismiss()
  await expect(page.getByRole('group', { name: 'Health', exact: true }).getByRole('spinbutton', { name: 'Build Points', exact: true })).toHaveValue('150')
  await page.getByRole('group', { name: 'Stamina', exact: true }).getByRole('spinbutton', { name: 'Build Points', exact: true }).fill('30')
  const skills = page.getByRole('region', { name: 'Skills', exact: true })
  await skills.getByRole('button', { name: 'Add Skill' }).click()
  await skills.locator(':scope > details').last().locator(':scope > summary').click()
  await skills.getByLabel('Skill Name').fill('Strike')
  await skills.getByRole('spinbutton', { name: 'Build Points', exact: true }).fill('90')
  for (const [label, category, cost] of [['0', 'Range', '-10'], ['Fire', 'Damage', '8'], ['Attack', 'Effect', '5'], ['Homebrew', '', '1']]) {
    await skills.getByRole('button', { name: 'Add Custom Tag', exact: true }).click()
    const summaries = skills.locator('.tag-editor > summary')
    await summaries.and(skills.getByText('New Tag', { exact: true })).click()
    const tagByName = (name: string) => skills.locator('.tag-editor').filter({ has: page.locator('summary').and(page.getByText(name, { exact: true })) })
    await tagByName('New Tag').getByLabel('Name', { exact: true }).fill(label)
    const tag = tagByName(label)
    await tag.getByLabel('Category').selectOption(category)
    await tag.getByLabel('Cost').fill(cost)
  }
  await expect(skills.locator('.tag-editor > summary')).toHaveText(['Attack', 'Fire', '0', 'Homebrew'])
  await skills.locator('.tag-editor').filter({ hasText: 'Homebrew' }).getByRole('button', { name: 'Add Variable' }).click()
  await skills.getByLabel('Variable Name').fill('X')
  await skills.getByLabel('Variable Value').fill('Cipher')

  await skills.getByRole('button', { name: 'Add Skill' }).click()
  await skills.locator(':scope > details').last().locator(':scope > summary').click()
  const passive = skills.locator(':scope > details').last()
  await passive.getByLabel('Skill Name').fill('Tireless')
  await passive.getByLabel('Function').selectOption('Passive')
  await passive.getByRole('spinbutton', { name: 'Build Points', exact: true }).fill('63')
  await passive.getByRole('button', { name: 'Add Custom Tag', exact: true }).click()
  await passive.locator('.tag-editor').last().locator(':scope > summary').click()
  await passive.getByLabel('Name', { exact: true }).fill('Reduce Fatigue')
  await passive.getByLabel('Category').selectOption('Boon')
  await passive.getByLabel('Cost').fill('0')

  const flaws = page.getByRole('region', { name: 'Flaws', exact: true })
  await flaws.getByRole('button', { name: 'Add Flaw' }).click()
  await flaws.locator(':scope > details').last().locator(':scope > summary').click()
  await flaws.getByLabel('Flaw Name').fill('Slow to Act')
  await flaws.getByRole('spinbutton', { name: 'Flaw Points', exact: true }).fill('55')
  await flaws.getByRole('button', { name: 'Add Custom Bane Tag', exact: true }).click()
  await flaws.locator('.tag-editor').last().locator(':scope > summary').click()
  await flaws.getByLabel('Name', { exact: true }).fill('Hinder Initiative')
  await flaws.getByLabel('Cost', { exact: true }).fill('5')

  await page.getByRole('button', { name: 'Save Sheet' }).click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: '150 Health', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Skills', exact: true }).getByRole('spinbutton')).toHaveCount(0)
  await page.getByText('76 Strike [Action] – [Attack] [Fire] [0] [Homebrew]', { exact: true }).click()
  await expect(page.getByText('[Homebrew] · X = Cipher')).toBeVisible()
  await page.getByText('Tireless [Passive] – Magnitude 10 [Reduce Fatigue]').click()
  await expect(page.getByText('Remainder BP 3')).toBeVisible()
  await page.getByText('Slow to Act [Flaw] – Magnitude 10 [Hinder Initiative]').click()
  await expect(page.getByText('Flaw Points 55')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)

  await page.getByRole('button', { name: 'Add Boon', exact: true }).click()
  const addBoon = page.getByRole('form', { name: 'Add Boon', exact: true })
  await addBoon.getByLabel('Boon', { exact: true }).fill('Boost X')
  await addBoon.getByRole('option', { name: 'Boost X', exact: true }).click()
  await addBoon.getByLabel('Variable X', { exact: true }).fill('Strike')
  await addBoon.getByRole('option', { name: /^Strike/ }).click()
  await addBoon.getByRole('button', { name: 'Confirm Add Boon', exact: true }).click()
  await expect(page.locator('.skill-card summary').filter({ hasText: 'Strike [Action]' }))
    .toHaveText('76 (77) Strike [Action] – [Attack] [Fire] [0] [Homebrew]')
  await expect(page.getByText('Skill Total 76 (77)', { exact: true })).toBeVisible()

  const duplicate = page.getByRole('button', { name: 'Duplicate', exact: true })
  const confirmDuplicate = page.getByRole('button', { name: 'Confirm Duplication', exact: true })
  await duplicate.click()
  await expect(confirmDuplicate).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Ilex', exact: true })).toBeVisible()
  await duplicate.click()
  await expect(confirmDuplicate).toHaveCount(0)
  await duplicate.click()
  await confirmDuplicate.click()
  await expect(page.getByRole('heading', { name: 'Ilex (copy)' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '150 Health', exact: true })).toBeVisible()
  const remove = page.getByRole('button', { name: 'Delete', exact: true })
  const confirmDeletion = page.getByRole('button', { name: 'Confirm Deletion', exact: true })
  await remove.click()
  await expect(confirmDeletion).toBeVisible()
  await expect(page.getByRole('button', { name: 'Keep Character', exact: true })).toHaveCount(0)
  await remove.click()
  await expect(confirmDeletion).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Ilex (copy)' })).toBeVisible()
  await remove.click()
  await confirmDeletion.click()
  await expect(page.getByRole('link', { name: 'Ilex', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ilex (copy)' })).toHaveCount(0)
})

test('the pack database upgrade keeps an earlier character editable', async ({ page }) => {
  await page.route('**/legacy-storage', (route) => route.fulfill({ contentType: 'text/html', body: '<title>Legacy storage</title>' }))
  await page.goto('/legacy-storage')
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('mutts-companion', 1)
    open.onupgradeneeded = () => { open.result.createObjectStore('characters', { keyPath: 'id' }) }
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const database = open.result
      const transaction = database.transaction('characters', 'readwrite')
      transaction.oncomplete = () => {
        database.close()
        resolve()
      }
      transaction.onabort = () => reject(transaction.error)
      transaction.objectStore('characters').add({
        id: '50a5f8d3-bb58-4ba7-ba55-823057d92c82',
        name: 'Earlier character',
        revision: 1,
        createdAt: '2026-11-27T01:00:00.000Z',
        updatedAt: '2026-11-27T01:00:00.000Z',
      })
    }
  }))
  await page.goto('/')
  await page.getByRole('link', { name: 'Earlier character', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Play trackers', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Build', exact: true }).click()
  const health = page.getByRole('group', { name: 'Health', exact: true }).getByRole('spinbutton', { name: 'Build Points', exact: true })
  await expect(health).toHaveValue('')
  await health.fill('60')
  await page.getByRole('button', { name: 'Save Sheet' }).click()
  await expect(page.getByText('60', { exact: true })).toBeVisible()
})

test('deletion in another tab preserves the unsaved Build draft until discarded', async ({ page, context }) => {
  await page.goto('/')
  await create(page, 'Ilex')
  const playUrl = page.url().replace(/\/build$/, '')
  await page.getByRole('textbox', { name: 'Character Name' }).fill('Unsaved name')

  const otherTab = await context.newPage()
  await otherTab.goto(playUrl)
  await otherTab.getByRole('button', { name: 'Delete' }).click()
  await otherTab.getByRole('button', { name: 'Confirm Deletion' }).click()
  await expect(otherTab.getByRole('heading', { name: 'Your Library' })).toBeVisible()

  await page.getByRole('button', { name: 'Save Sheet' }).click()
  await expect(page.getByRole('alert')).toContainText('Your draft is still visible')
  await expect(page.getByRole('textbox', { name: 'Character Name' })).toHaveValue('Unsaved name')
  await page.getByRole('button', { name: 'Discard Draft' }).click()
  await expect(page.getByRole('heading', { name: 'Your Library' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ilex', exact: true })).toHaveCount(0)
})
