import { test, expect } from '@playwright/test'
import { classifyTextFiles } from './sheet-actions'
import { deploy, initiative } from './deploy'

// SRD 44 · Recurring X. Confirming the Bane and resolving its Damage are separate events.
test('Recurring Fire on application survives a reload and resolves only once',async({page})=>{
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/')
  await page.getByLabel('Import TXT Sheets',{exact:true}).setInputFiles({
    name:'Mara.txt',mimeType:'text/plain',
    buffer:Buffer.from('Mara\n50 Health\n50 Stamina\n75 Ember [Action] [Attack] [Recurring Fire] [Self]'),
  })
  await classifyTextFiles(page,['enemy'])
  await button('Import 1 Sheet').click()
  await page.getByRole('link',{name:'Combat Tracker',exact:true}).click()
  await button('Add Enemies').click()
  await button('Add to Combat').click()
  await initiative(page,['Mara 1'])
  await deploy(page)
  await button('End Turn').click()
  await page.getByLabel('D100',{exact:true}).fill('15')
  await button('Add Action Points').click()
  await page.getByRole('article',{name:'Mara 1'}).getByRole('link').click()
  await button('Use Ember').click()
  await page.locator('.roll-dice input').fill('38')
  await button('Pay Cost').click()
  await page.locator('.fdos-outcome').getByRole('button',{name:'Confirm'}).click()
  const apply=button('Apply Damage')
  await expect(apply).toBeVisible()
  await page.reload()
  await expect(page.getByRole('dialog').filter({has:apply})).toContainText('0 → 8')
  await apply.click()
  await expect(apply).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('spinbutton',{name:'Damage Value',exact:true})).toHaveValue('8')
  await expect(apply).toHaveCount(0)
})
