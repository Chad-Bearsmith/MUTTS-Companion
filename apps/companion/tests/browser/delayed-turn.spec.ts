import { initiative, deploy } from './deploy'
import { classifyTextFiles } from './sheet-actions'
import { test, expect } from '@playwright/test'
for (const scenario of ['removed','single','multiple']) test(scenario==='removed'
  ? 'Delayed N · a former caster’s paid roll survives local removal and reload'
  : scenario==='multiple' ? 'Delayed 2 · Resolve opens the one due use, the sheet lists both'
  : 'Delayed N · Release Skill waits for the slower caster in local combat', async ({ page }) => {
  const removed=scenario==='removed', multiple=scenario==='multiple'
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  await page.goto('/')
  await page
    .getByLabel('Import TXT Sheets', { exact: true })
    .setInputFiles({
      name: 'Mara.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Mara\n50 Health\n50 Stamina\n75 Echo [Action] '+(removed?'[Attack] [Slashing] [Fire] [Delayed 1] [Any]':'[Recover] [Delayed '+(multiple?2:1)+'] [Self]')),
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
  if (removed) {
    await page.getByRole('group',{name:'Choose Damage'}).getByRole('button',{name:/^Fire/}).click()
    await button('Choose Targets').click()
    await page.getByRole('checkbox',{name:'Mara 1'}).check()
    await button('Confirm').click()
  }
  await page.locator('.roll-dice input').fill(removed?'92':'38')
  await button('Pay Cost').click()
  await expect(page.getByText(/Waiting for the declared turn/)).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
  await link('← Combat Tracker').click()
  await button('End Turn').click()
  await expect(page.getByText('1 Unresolved Skill Use')).toHaveCount(0)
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
  if (removed) {
    await button('Remove Mara 2').click()
    await button('Remove').click()
    await expect(button('Remove Mara 2')).toHaveCount(0)
    await page.reload()
  }
  await button('End Turn').click()
  // Mara 1 has 8 AP. A real threshold reduction still needs confirmation.
  const end = page.getByRole('dialog', { name:'End of Turn' })
  await expect(end).toContainText('8 → 5')
  await expect(end).not.toContainText('Unresolved Skill Use')
  await end.getByRole('button',{name:'End Turn',exact:true}).click()
  if (multiple) {
    await start()
    await page.getByRole('article', { name: 'Mara 2' }).getByRole('link').click()
    await page.getByRole('button', { name: /^1 pending use/ }).click()
    await button('New Use').click()
    await page.locator('.roll-dice input').fill('34')
    await button('Pay Cost').click()
    await expect(page.getByText(/Waiting for the declared turn/)).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click()
    await link('← Combat Tracker').click()
    await button('End Turn').click()
    await end.getByRole('button',{name:'End Turn',exact:true}).click()
    await start()
    await button('End Turn').click()
    await end.getByRole('button',{name:'End Turn',exact:true}).click()
    await button('Resolve').click()
    await expect(button('Release Skill')).toBeEnabled()
    await expect(page.getByRole('dialog').last()).toContainText('Round 3 · Use 1')
    await page.getByRole('dialog').last().getByRole('button',{name:'Close',exact:true}).click()
    await button('Later').click()
    await page.getByRole('article', { name: 'Mara 2' }).getByRole('link').click()
    await page.getByRole('button', { name: /^2 pending uses/ }).click()
    await expect(page.locator('.pending-list button').first()).toContainText('1 Turn Left')
    await expect(page.locator('.pending-list button').last()).toContainText('Ready')
    return
  }
  if (removed) {
    const record = button('Record Resolution')
    await expect(record).toBeVisible()
    await page.reload()
    await expect(page.getByRole('dialog')).toContainText('Mara 2 · Echo')
    await expect(page.getByRole('dialog')).toContainText('1 AP paid')
    await expect(page.getByRole('dialog')).toContainText('Fire · Skill Total 75')
    await expect(page.getByRole('dialog')).toContainText('D100 92 · 17 DoF')
    await record.click()
    await expect(record).toHaveCount(0)
    await page.reload()
    await expect(button('Add Action Points')).toBeVisible()
    await expect(record).toHaveCount(0)
    return
  }
  await button('Later').click()
  await check()
  await expect(button('Release Skill')).toBeEnabled()
})

test('Delay · the GM can release a departed caster’s Compel after a reload and choose the compulsion once',async({page})=>{
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/')
  await page.getByLabel('Import TXT Sheets',{exact:true}).setInputFiles({
    name:'Echo.txt',mimeType:'text/plain',
    buffer:Buffer.from('Echo\n50 Health\n50 Stamina\n75 Order [Action] [Attack] [Compel] [Delay] [Any]'),
  })
  await classifyTextFiles(page,['enemy'])
  await button('Import 1 Sheet').click()
  await page.getByRole('link',{name:'Combat Tracker'}).click()
  await button('Add Enemies').click()
  await page.getByLabel('Quantity').fill('2')
  await button('Add to Combat').click()
  await initiative(page,['Echo 1','Echo 2'])
  for(const zone of [2,3]){
    await deploy(page,zone)
    await button('End Turn').click()
  }
  await page.getByLabel('D100',{exact:true}).fill('15')
  await button('Add Action Points').click()
  await page.getByRole('article',{name:'Echo 1'}).getByRole('link').click()
  await button('Use Order').click()
  await page.getByRole('combobox',{name:'Resolve',exact:true}).selectOption('later')
  await page.getByRole('combobox',{name:'Targets & Selections'}).selectOption('later')
  await page.locator('.roll-dice input').fill('38')
  await button('Pay Cost').click()
  await expect(button('Release Skill')).toBeVisible()
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click()
  await page.getByRole('link',{name:'← Combat Tracker'}).click()
  await button('Remove Echo 1').click()
  await button('Remove').click()
  await expect(button('Remove Echo 1')).toHaveCount(0)
  await page.reload()
  await page.getByLabel('D100',{exact:true}).fill('15')
  await button('Add Action Points').click()
  await page.getByText('Echo 1 · Order · Delayed Indefinitely',{exact:true}).click()
  await expect(page.getByText(/D100 38/)).toBeVisible()
  await button('Choose Targets').click()
  await page.getByRole('checkbox',{name:'Echo 2'}).check()
  await button('Confirm').click()
  await expect(button('Release Skill')).toBeDisabled()
  await page.getByLabel('Compulsion',{exact:true}).fill('Guard the gate')
  await button('Release Skill').click()
  await expect(button('Record Resolution')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('dialog')).toContainText('Compulsion · Guard the gate')
  await button('Record Resolution').click()
  await expect(button('Record Resolution')).toHaveCount(0)
  await expect(button('End Turn')).toBeVisible()
})
