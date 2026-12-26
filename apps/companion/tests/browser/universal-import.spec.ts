import { openTextFiles } from './sheet-actions'
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { parseBackup } from '@mutts/core/domain/backup'

const txt = (name: string, text: string) => ({name, mimeType:'text/plain', buffer:Buffer.from(text)})
const skill = '65 Ember Lance [Action] [Attack] [Fire] [1]'
const flaw = 'Frayed Nerves [Flaw] [10 When Failure] Magnitude 1 [Misfortune Stamina]'

test('all five tabs share the same controls and import all five TXT types in one offline batch',async ({page, context})=>{
  const link=(name:string)=>page.getByRole('link',{name,exact:true})
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const picker=page.locator('input#txt-files')
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  const tabs=['Characters','Enemies','Skills','Flaws','Environmental Zones']
  for (const tab of tabs) {
    await link(tab).click()
    await expect(button('Export Library')).toBeVisible()
    await expect(page.getByLabel('Import Sheets & Library',{exact:true})).toBeAttached()
    await expect(picker).toBeAttached()
    await expect(page.locator('.backups input[type=file]')).toHaveCount(2)
  }
  await page.setViewportSize({width:320,height:750})
  await picker.setInputFiles([
    txt('a.txt','Character Name: Rowan\n50 Health'),
    txt('b.txt','Enemy Name: Stone Hound\n40 Health'),
    txt('c.txt',skill), txt('d.txt',flaw),
    txt('e.txt','Extreme Heat [E Rank]\n• Combat Zones: 12345\n• Magnitude 10 [Fatigue]')
  ])
  const dialog=page.getByRole('dialog')
  const type=dialog.getByRole('combobox',{name:'Sheet Type',exact:true})
  for (const [i,name] of tabs.entries()) {
    await dialog.getByRole('tab',{name,exact:true}).click()
    await openTextFiles(page)
    await expect(type).toHaveValue(['character','enemy','skill','flaw','environment'][i])
  }
  await dialog.getByRole('tab',{name:'Flaws'}).click()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
  await expect(button('Import 5 Sheets')).toBeDisabled()
  await page.getByRole('combobox',{name:/Misfortune Stamina/}).selectOption({index:1})
  await button('Import 5 Sheets').click()
  await expect(picker).toHaveAccessibleDescription('No Files Chosen')
  await page.reload()
  const names=['Rowan','Stone Hound','Ember Lance','Frayed Nerves','Extreme Heat [E Rank]']
  for (const [i,tab] of tabs.entries()) {
    await link(tab).click()
    await expect(link(names[i])).toBeVisible()
  }
  await link('Skills').click()
  const download=page.waitForEvent('download')
  await button('Export Library').click()
  await page.getByRole('dialog',{name:'Export Library'}).getByRole('button',{name:'Export Library'}).click()
  const backup=parseBackup(await readFile(await (await download).path(),'utf8'))
  expect(backup.characters).toHaveLength(2)
  expect(backup.savedEntries).toHaveLength(2)
  expect(backup.environmentalZones).toHaveLength(1)
})

test('mixed lists retain unchecked entries for the next import',async ({page})=>{
  await page.goto('/')
  await page.getByLabel('Import TXT Sheets',{exact:true}).setInputFiles(txt('mixed.txt',skill+'\n'+flaw))
  await openTextFiles(page)
  const type=page.getByRole('combobox',{name:'Sheet Type',exact:true})
  await expect(type).toHaveValue('mixed')
  await page.getByRole('tab',{name:'Flaws'}).click()
  const skip=page.getByLabel('Import Frayed Nerves')
  await skip.uncheck()
  await page.getByRole('button',{name:'Import 1 Skill'}).click()
  await expect(type).toHaveValue('flaw')
  await expect(skip).not.toBeChecked()
  await skip.check()
  await page.getByRole('combobox',{name:/Misfortune Stamina/}).selectOption({index:1})
  await page.getByRole('button',{name:'Import 1 Flaw'}).click()
  await expect(type).toHaveCount(0)
  await page.getByRole('link',{name:'Flaws',exact:true}).click()
  await expect(page.getByRole('link',{name:'Frayed Nerves',exact:true})).toHaveCount(1)
})

test('standalone JSON can include both kinds and import only the chosen definitions',async ({page})=>{
  await page.goto('/')
  const data={
    format:'mutts-items',schemaVersion:1,
    skills:[{id:crypto.randomUUID(),name:'Duel',description:'',tags:[],function:'Action',total:null,buildPoints:null}],
    flaws:[{id:crypto.randomUUID(),name:'Rival',description:'',tags:[],flawPoints:null,magnitude:null,bane:null}]
  }
  const file={name:'both.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))}
  const picker=page.getByLabel('Import Sheets & Library',{exact:true})
  await picker.setInputFiles(file)
  const dialog=page.getByRole('dialog',{name:'Import Sheets & Library'})
  await dialog.getByRole('tab',{name:'Skills',exact:true}).click()
  await dialog.getByRole('checkbox',{name:'Duel'}).uncheck()
  await dialog.getByRole('button',{name:'Import',exact:true}).click()
  await expect(page.getByText('Imported 1 Flaw.',{exact:true})).toBeVisible()
  await page.getByRole('link',{name:'Flaws',exact:true}).click()
  await expect(page.getByRole('link',{name:'Rival',exact:true})).toBeVisible()
  await page.getByRole('link',{name:'Skills',exact:true}).click()
  await expect(page.getByRole('link',{name:'Duel',exact:true})).toHaveCount(0)
  await picker.setInputFiles(file)
  await dialog.getByRole('button',{name:'Import',exact:true}).click()
  await expect(page.getByText('Imported 1 Skill and 1 Flaw.',{exact:true})).toBeVisible()
  await expect(page.getByRole('link',{name:'Duel',exact:true})).toBeVisible()
})
