import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { example, tag } from '../activation-fixture'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { waitForBuildSave } from './sheet-actions'

test('Create Copies relinks both Summon Tags to the new standalone Skill offline',async ({page,context})=>{
  const prism={id:crypto.randomUUID(),name:'Prism',function:'Independent' as const,total:20,description:'',
    tags:[tag('independent.summon')],buildPoints:null}
  const debt={id:crypto.randomUUID(),name:'Debt',description:'',flawPoints:null,magnitude:5,
    bane:tag('flaw-bane.hinder-initiative'),tags:['when','while'].map(kind=>({
      ...tag('flaw.n-'+kind+'-summon-x',{N:'5',X:prism.name}),whenTarget:{kind:'Skill' as const,id:prism.id},
    }))}
  const backup=createBackup([],undefined,[],[],[{entry:prism},{entry:debt}])
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  const dialog=page.getByRole('dialog')
  for(const copy of [false,true]){
    await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
      name:'library.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup)),
    })
    if(copy)await dialog.getByLabel('Existing Sheets').selectOption('Copy')
    await dialog.getByRole('button',{name:'Import',exact:true}).click()
    await expect(dialog).toHaveCount(0)
  }
  await page.reload()
  const download=page.waitForEvent('download')
  await page.getByRole('button',{name:'Export Library',exact:true}).click()
  await dialog.getByRole('button',{name:'Export Library',exact:true}).click()
  const rows=parseBackup(await readFile(await (await download).path(),'utf8')).savedEntries!
  expect(rows).toHaveLength(4)
  const entries=rows.map(r=>r.entry)
  for(const suffix of ['',' (Copy)']){
    const skill=entries.find(e=>e.name===prism.name+suffix)!
    const flaw=entries.find(e=>e.name===debt.name+suffix)!
    expect(skill.id===prism.id).toBe(!suffix)
    expect(flaw.tags.map(t=>t.whenTarget?.id)).toEqual([skill.id,skill.id])
    expect(flaw.tags.map(t=>t.variables.find(v=>v.name==='X')?.value)).toEqual([skill.name,skill.name])
  }
})

test('Offline Flaw editors find library Summons and show a shared rename before reload',async ({page,context})=>{
  const person=example()
  const light={id:crypto.randomUUID(),name:'Only Light',function:'Action' as const,description:'',
    tags:[tag('unique.shared-only')],buildPoints:null,total:55}
  const mirror={id:crypto.randomUUID(),name:'Mirror',description:'',flawPoints:null,magnitude:5,
    bane:tag('flaw-bane.hinder-initiative'),tags:[{...tag('flaw.n-when-x',{N:'6',X:light.name}),
      whenTarget:{kind:'Skill' as const,id:light.id}}]}
  const glass={id:crypto.randomUUID(),name:'Glass',function:'Independent' as const,total:20,description:'',
    tags:[tag('independent.summon')],buildPoints:null,entity:{...emptyIndependentBuild(),flaws:[mirror]}}
  person.sheet.skills=[light,glass]
  const prism={...glass,id:crypto.randomUUID(),name:'Prism',entity:emptyIndependentBuild()}
  const debt={...mirror,id:crypto.randomUUID(),name:'Debt',tags:[{...tag('flaw.n-when-summon-x',{N:'5',X:prism.name}),
    whenTarget:{kind:'Skill' as const,id:prism.id}}]}
  const backup=createBackup([person],undefined,[],[],[{entry:prism},{entry:debt}])
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  const link=(name:string)=>page.getByRole('link',{name,exact:true})
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'bindings.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup)),
  })
  await button('Import').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await link('Mara').click()
  await link('Build').click()
  await page.locator('summary.ledger-summary').filter({hasText:light.name}).click()
  await button('Edit Name and Description').click()
  await page.getByLabel('Skill Name',{exact:true}).fill('Radiance')
  await button('Save').click()
  await waitForBuildSave(page)
  await link('Independent').click()
  await link('Open Glass Sheet').click()
  await link('Flaws').click()
  await expect(page.locator('.entry-title').filter({hasText:'Mirror'})).toContainText('6 When Radiance')
  await page.goto('/')
  await link('Flaws').click()
  await link('Debt').click()
  await page.locator('summary').filter({hasText:'When Summon'}).first().click()
  await expect(page.getByLabel('Summon Skill (X)',{exact:true})).toHaveValue('Prism')
  await expect(page.getByText('Review the missing Skill.')).toHaveCount(0)
})
