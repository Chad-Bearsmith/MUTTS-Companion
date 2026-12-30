import {expect,test} from '@playwright/test'
import {classifyTextFiles} from './sheet-actions'
import {initiative,deploy} from './deploy'
for(const [tags,title] of [
  ['', 'Edition 45 · dual-role Interpose previews one replacement or all pending recipients'],
  [' [Automatic] [Initiator Only] [Recipient Only]', 'Edition 45 · Automatic uses Initiator and Interpose without another choice'],
  [' [Automatic] [Recipient Only]', 'Edition 46 · one automatic Interpose shows one Opposition for both recipients offline'],
])test(title,async({page,context})=>{
  test.setTimeout(90000)
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  const btn=(name:string)=>page.getByRole('button',{name,exact:true})
  const link=(name:string)=>page.getByRole('link',{name,exact:true})
  await page.getByLabel('Import TXT Sheets',{exact:true}).setInputFiles({name:'Mara.txt',mimeType:'text/plain',buffer:Buffer.from('Mara\n50 Health\n50 Stamina\n75 Flame [Action] [Attack] [Fire] [2 Targets] [Any]\n75 Shield [Reaction] [On Attack] [Defend] [Interpose] [Reactive] [Innate] [Any]'+tags)})
  await classifyTextFiles(page,['enemy'])
  await btn('Import 1 Sheet').click()
  await link('Combat Tracker').click()
  await btn('Add Enemies').click()
  await page.getByLabel('Quantity').fill('3')
  await btn('Add to Combat').click()
  await initiative(page,['Mara 1','Mara 2','Mara 3'])
  for(const zone of [2,3,4]){await deploy(page,zone); await btn('End Turn').click()}
  await page.getByLabel('D100',{exact:true}).fill('15')
  await btn('Add Action Points').click()
  await page.getByRole('article',{name:'Mara 1'}).getByRole('link').click()
  await btn('Use Flame').click()
  await btn('Choose Targets').click()
  for(const name of ['Mara 1','Mara 2'])await page.getByRole('checkbox',{name,exact:true}).check()
  await btn('Confirm').click()
  await page.locator('.roll-dice input').fill('38')
  await btn('Pay Cost').click()
  await page.locator('.reaction-list section').filter({hasText:'Mara 3'}).getByRole('button',{name:'Use Shield'}).click()
  if(tags){
    await expect(page.locator('.interpose-option')).toContainText('Mara 1, Mara 2 → Mara 3')
    await expect(page.getByLabel('Interpose',{exact:true})).toHaveCount(0)
    await expect(btn('Recipient')).toHaveCount(0)
    await expect(btn('Initiator')).toHaveCount(0)
    await page.locator('.roll-dice input').last().fill('38')
    await btn('Pay Cost').last().click()
    const record=btn('Record Opposition')
    if(tags.includes('[Initiator Only]'))await expect(record).toBeVisible()
    else{
      await record.first().click()
      await expect(page.getByText('1 of 2 Resolved',{exact:true})).toBeVisible()
      await record.click()
      const summary=page.locator('.redirected')
      await expect(summary).toContainText('Mara 3 · Interposed for Mara 1, Mara 2')
      await expect(summary).toContainText('Shield · 37 FDoS')
    }
    return
  }
  await btn('Choose Targets').click()
  await page.getByRole('checkbox',{name:'Mara 1',exact:true}).check()
  await btn('Recipient').last().click()
  await expect(page.getByText('Affects Mara 1 only.')).toBeVisible()
  await btn('Confirm').click()
  await page.getByLabel('Interpose',{exact:true}).check()
  await expect(page.locator('.interpose-option')).toContainText('Mara 1 → Mara 3')
  await btn('Initiator').click()
  await expect(page.locator('.interpose-option')).toContainText('Mara 1, Mara 2 → Mara 3')
  await btn('Recipient').click()
  await expect(page.locator('.interpose-option')).toContainText('Mara 1 → Mara 3')
})
