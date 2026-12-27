import {initiative,deploy} from './deploy'
import { classifyTextFiles } from './sheet-actions'
import { expect, test, type Page } from '@playwright/test'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const link = (p: Page, name: string) => p.getByRole('link', { name, exact: true })
async function seed(p: Page, names: string[]) {
  await p.goto('/')
  await expect(p.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await p.getByLabel('Import TXT Sheets', { exact: true }).setInputFiles(
    names.map((name) => ({
      name: name + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        name +
          '\n• 50 Health\n• 50 Stamina' +
          (name === 'Mara'
            ? '\n• 100 Ember Lance [Action] – [Attack] [Fire] [Transferable] [No Improvement] [9 Uses] [1]\n• 80 Searing Arc [Action] – [Attack] [Fire] [Attached To Ember Lance] [No Improvement] [0]'
            : ''),
      ),
    })),
  )
  await classifyTextFiles(p, names.map(() => 'character'))
  await button(p, names.length === 1 ? 'Import 1 Sheet' : 'Import 2 Sheets').click()
  await link(p, 'Characters').click()
  await link(p, names[0]).click()
  const url = p.url()
  const ap = p.getByLabel('Action Points', { exact: true })
  await ap.fill('3')
  await ap.blur()
  await link(p, 'Combat Tracker').click()
  return url
}
async function add(p: Page, name: string) {
  await button(p, 'Add Characters').click()
  await button(p, 'Add to Combat').click()
  await expect(p.getByRole('article',{name,exact:true})).toBeVisible()
}
async function start(p: Page) {
  await p.getByRole('article', { name: 'Mara', exact: true }).getByRole('link').click()
  // Deployment clears AP. Give Mara her playtest budget in the normal round.
  const ap=p.locator('.play-sheet').getByLabel('Action Points',{exact:true})
  await expect(ap).toHaveValue('0')
  await ap.fill('3')
  await ap.blur()
  await expect(ap).toHaveValue('3')
  await p.locator('summary').filter({ hasText: 'Ember Lance' }).first().click()
  await p.getByRole('button', { name: /Transfer Skill/ }).click()
  const dialog = p.getByRole('dialog')
  await expect(dialog).toContainText('Searing Arc')
  await expect(dialog).toContainText('9 of 9 Uses')
  await dialog.getByRole('checkbox').check()
  await dialog.screenshot({ path: test.info().outputPath('transfer.png') })
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
}
test('Transferable · offline local combat can also move both library Skills without charging library AP', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 780 })
  const url = await seed(page, ['Mara', 'Rowan'])
  await context.setOffline(true)
  await add(page, 'Mara')
  await add(page, 'Rowan')
  await initiative(page,['Mara','Rowan'])
  await deploy(page)
  await button(page,'End Turn').click()
  await deploy(page)
  await button(page,'End Turn').click()
  await button(page,'Later').click()
  await start(page)
  await button(page, 'Confirm Transfer').click()
  await expect(page.getByRole('dialog')).toContainText('Transferred to Rowan')
  await button(page, 'Done').click()
  await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('2')
  await page.goto(url)
  await expect(link(page,'← Combat Tracker')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('2')
  await link(page,'← Combat Tracker').click()
  await button(page,'Later').click()
  await button(page,'End Scene/Combat').click()
  await button(page,'Confirm').click()
  await expect(page.locator('.combat-row')).toHaveCount(0)
  await page.goto(url)
  await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('0')
  await expect(page.locator('.play-sheet')).not.toContainText('Ember Lance')
  await link(page, '← Characters').click()
  await link(page, 'Rowan').click()
  await expect(page.locator('.play-sheet')).toContainText('Searing Arc')
})
test('Transferable · two seats decline then approve, each consenting to update their own library', async ({
  browser,
}) => {
  test.skip(!process.env.MUTTS_SHARED_TEST_URL)
  const host = await browser.newPage(),
    player = await browser.newPage({ viewport: { width: 390, height: 850 } })
  const saved = await seed(host, ['Rowan']),
    source = await seed(player, ['Mara'])
  const code = 'trade-' + crypto.randomUUID().slice(0, 8)
  await button(host, 'Host Encounter').click()
  await host.getByLabel('Encounter Code').fill(code)
  await button(host, 'Create Encounter').click()
  await expect(button(host, 'Invite Players')).toBeVisible()
  await add(host, 'Rowan')
  await button(player, 'Join Encounter').click()
  await player.getByLabel('Encounter Code').fill(code)
  await button(player, 'Join').click()
  await player.locator('.shared-tracker .tracker-header button').click()
  await button(player, 'Join Encounter').click()
  await expect(host.getByRole('article',{name:'Mara'})).toBeVisible()
  await initiative(host,['Rowan','Mara'])
  await deploy(host)
  await button(host,'End Turn').click()
  await deploy(player)
  await button(host,'End Turn').click()
  await button(host,'Later').click()
  await expect(button(host,'Move Mara')).toHaveText('2')
  await start(player)
  await button(player, 'Request Transfer').click()
  await button(host, 'Decline').click()
  for (const p of [host, player]) await button(p, 'Done').click()
  await expect(player.getByLabel('Action Points', { exact: true })).toHaveValue('3')
  await player.getByRole('button', { name: /Transfer Skill/ }).click()
  await player.getByRole('dialog').getByRole('checkbox').check()
  await button(player, 'Request Transfer').click()
  await host.getByRole('dialog').getByRole('checkbox').check()
  await button(host, 'Accept Transfer').click()
  for (const p of [host, player]) await button(p, 'Done').click()
  await expect(player.getByLabel('Action Points', { exact: true })).toHaveValue('2')
  const damage = player.getByLabel('Damage Value', {exact:true})
  await damage.fill('27')
  await damage.blur()
  await expect(host.getByRole('article',{name:'Mara',exact:true}).getByLabel('Damage Value',{exact:true})).toHaveValue('27')
  await player.context().setOffline(true)
  await button(host,'End Shared Encounter').click()
  await host.getByRole('dialog').getByRole('button',{name:'End Shared Encounter'}).click()
  await expect(button(host,'Host Encounter')).toBeVisible()
  await player.context().setOffline(false)
  await player.reload()
  await expect(player.locator('.shared-tracker [role=status]')).toContainText('ended')
  await player.goto(source)
  await expect(damage).toHaveValue('27')
  await expect(player.getByLabel('Action Points',{exact:true})).toHaveValue('0')
  await host.goto(saved)
  await host.reload()
  await expect(player.locator('.play-sheet')).not.toContainText('Ember Lance')
  await expect(host.locator('.play-sheet')).toContainText('Searing Arc')
})
