import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { tag } from '../activation-fixture'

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
