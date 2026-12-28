import { initiative, deploy } from './deploy'
import { classifyTextFiles } from './sheet-actions'
import { test, expect } from '@playwright/test'
test('Delayed N · Release Skill waits for the slower caster in local combat', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  await page.goto('/')
  await page
    .getByLabel('Import TXT Sheets', { exact: true })
    .setInputFiles({
      name: 'Mara.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Mara\n50 Health\n50 Stamina\n75 Echo [Action] [Recover] [Delayed 1] [Self]'),
    })
  await classifyTextFiles(page, ['enemy'])
  await button('Import 1 Sheet').click()
  await link('Combat Tracker').click()
  await button('Add Enemies').click()
  await page.getByLabel('Quantity').fill('2')
  await button('Add to Combat').click()
  await initiative(page, ['Mara 1', 'Mara 2'])
  for (const zone of [2, 3]) {
    await deploy(page, zone)
    await button('End Turn').click()
  }
  const start = async () => {
    await page.getByLabel('D100', { exact: true }).fill('15')
    await button('Add Action Points').click()
  }
  await start()
  await button('End Turn').click()
  await start()
  await page.getByRole('article', { name: 'Mara 2' }).getByRole('link').click()
  await button('Use Echo').click()
  await page.locator('.roll-dice input').fill('38')
  await button('Pay Cost').click()
  await expect(page.getByText(/Waiting for the declared turn/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
  await link('← Combat Tracker').click()
  await button('End Turn').click()
  await page.getByRole('dialog').getByRole('button', { name: 'End Turn', exact: true }).click()
  await start()
  const check = async () => {
    await page.getByRole('article', { name: 'Mara 2' }).getByRole('link').click()
    await page.getByRole('button', { name: /^1 pending use/ }).click()
    await page.locator('.pending-list button').click()
  }
  await check()
  await expect(page.getByText(/Waiting for the declared turn/)).toBeVisible()
  await expect(button('Release Skill')).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
  await link('← Combat Tracker').click()
  await button('End Turn').click()
  await page.getByRole('dialog').getByRole('button', { name: 'End Turn', exact: true }).click()
  await button('Later').click()
  await check()
  await expect(button('Release Skill')).toBeEnabled()
})
