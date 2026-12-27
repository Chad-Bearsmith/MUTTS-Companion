import { expect, test } from '@playwright/test'
import { initiative, deploy } from './deploy'
import { classifyTextFiles } from './sheet-actions'

// SRD · Move and Reaction Skills. A Skill can cover several Zones without another AP charge.
test('Move and Reaction use the declared recipient on an offline phone', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const check = (name: string) => page.getByRole('checkbox', { name, exact: true })
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.getByLabel('Import TXT Sheets', { exact: true }).setInputFiles([
    {
      name: 'hound.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'Hound\n• 50 Health\n• 50 Stamina\n• 99 Gale [Action] – [Move] [Any]\n• 80 Counter [Reaction] – [On Move] [Move] [Any]\n• 75 Swift [Reaction] – [On Move] [Move] [Automatic] [Any]\n• 70 Return [Reaction] – [On Reaction] [Move] [Reactive] [Any]',
      ),
    },
  ])
  await classifyTextFiles(page, ['enemy'])
  await button('Import 1 Sheet').click()
  await page.getByRole('link', { name: 'Combat Tracker' }).click()
  await button('Add Enemies').click()
  await page.getByLabel('Quantity').fill('3')
  await button('Add to Combat').click()
  await initiative(page, ['Hound 1', 'Hound 2', 'Hound 3'])
  for (const zone of [2, 3, 4]) {
    await deploy(page, zone)
    await button('End Turn').click()
  }
  await button('Later').click()
  await page.getByRole('article', { name: 'Hound 1' }).getByRole('link').click()
  const ap = page.locator('.play-sheet').getByLabel('Action Points', { exact: true })
  await ap.fill('3')
  await ap.blur()
  await button('Use Gale').click()
  await button('Choose Targets').click()
  await check('Hound 2').check()
  await button('Done').click()
  await page.getByLabel('D100 Gale', { exact: true }).fill('38')
  await button('Pay Cost').click()
  await button('Destination 5').click()
  for (const box of await page.locator('.zo-dests button').all()) expect((await box.boundingBox())!.width).toBeGreaterThanOrEqual(44)
  await expect(page.getByRole('dialog')).toContainText('3 → 5')
  await button('Confirm Movement').click()
  await expect(ap).toHaveValue('2')
  await page.reload()
  await button('Use Return').click()
  await expect(page.getByRole('combobox', { name: 'Trigger' })).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click()
  await button('Use Swift').click()
  const trigger = page.getByRole('combobox', { name: 'Trigger' })
  const targets = page.locator('.target-step')
  await expect(targets).toContainText('At the Table')
  await trigger.selectOption({ label: 'Hound 1 · Gale · Use 1' })
  await expect(targets).toContainText('Hound 1, Hound 2')
  await expect(targets).not.toContainText('Hound 3')
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click()
  await button('Use Counter').click()
  await page.getByRole('combobox', { name: 'Trigger' }).selectOption({ label: 'Hound 1 · Gale · Use 1' })
  await button('Choose Targets').click()
  await expect(check('Hound 2')).toBeEnabled()
  await expect(check('Hound 3')).toHaveCount(0)
  await check('Show Ineligible').check()
  await expect(check('Hound 3')).toBeDisabled()
  await expect(page.getByRole('dialog').last()).toContainText('Outside Trigger')
})
