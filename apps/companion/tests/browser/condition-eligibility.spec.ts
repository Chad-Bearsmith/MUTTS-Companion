import { test, expect } from '@playwright/test'
import { createBackup } from '@mutts/core/domain/backup'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { emptyEntityPlay, emptyPlay } from '@mutts/core/domain/play'
import { example, tag } from '../activation-fixture'
import { environmentalEffect } from '../../src/library/environment'

test('Disable and Inactivate on an offline phone · spend once and resume without Fortune',async ({page,context})=>{
  const a=example()
  const id=crypto.randomUUID()
  a.sheet.skills=[{id,name:'Jab',description:'',total:75,buildPoints:null,function:'Action',
    tags:[tag('effect.attack'),tag('damage.fire'),tag('range.any')]}]
  a.play={...emptyPlay(),manualCombat:true}
  a.play.root.ap=3
  a.play.root.effects=[
    environmentalEffect('condition.bane.disable-x',1,'Jab','skill:'+id),
    environmentalEffect('condition.bane.inactivate-x',4,'Fortune'),
    environmentalEffect('condition.boon.fortune',3),
  ]
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const link=(name:string)=>page.getByRole('link',{name,exact:true})
  await page.setViewportSize({width:360,height:800})
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'mara.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createBackup([a]))),
  })
  await button('Import').click()
  await link('Mara').click()
  await link('Combat').click()
  await button('Use Jab').click()
  await expect(page.getByText('Disabled · Jab')).toBeVisible()
  await expect(button('Pay Cost')).toBeDisabled()
  await button('Cancel').last().click()
  await link('Effects').click()
  await page.locator('summary.source-group-head').filter({hasText:'Disable Jab'}).first().click()
  await button('Spend 1 AP to Reduce').click()
  await expect(button('Spend 1 AP to Reduce')).toHaveCount(0)
  await page.reload()
  await link('Combat').click()
  const ap=page.getByLabel('Action Points',{exact:true})
  await expect(ap).toHaveValue('2')
  await button('Use Jab').click()
  await page.locator('.roll-dice input').fill('81')
  await button('Pay Cost').click()
  await expect(page.locator('.roll-receipt')).toContainText('6 DoF')
  await expect(ap).toHaveValue('1')
})

test('Disable · an offline Independent can spend parent AP and choose its own pool when funded',async({page,context})=>{
  const a=example()
  const id=crypto.randomUUID(),jab=crypto.randomUUID()
  const entity=emptyIndependentBuild()
  entity.skills=[{id:jab,name:'Jab',description:'',total:75,buildPoints:null,function:'Action',
    tags:[tag('effect.attack'),tag('damage.fire'),tag('range.any')]}]
  a.sheet.skills=[{id,name:'Ashwing',description:'',total:50,buildPoints:null,function:'Independent',entity,
    tags:[tag('independent.autonomous-n',{N:'2'})]}]
  a.play={...emptyPlay(),manualCombat:true}
  a.play.root.ap=5
  a.play.independent=[{id,state:{...emptyEntityPlay(0),effects:[
    {...environmentalEffect('condition.bane.disable-x',3,'Jab','skill:'+jab),source:'Hex'},
  ]}}]
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'mara.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createBackup([a]))),
  })
  await page.getByRole('button',{name:'Import',exact:true}).click()
  const tab=(name:string)=>page.getByRole('link',{name,exact:true}).click()
  await tab('Mara')
  await tab('Independent')
  await page.getByRole('link',{name:'Open Ashwing Sheet'}).click()
  const group=page.locator('details.source-group').filter({hasText:'Disable Jab'})
  const parent=page.getByRole('spinbutton',{name:'Parent Action Points',exact:true})
  const own=page.getByRole('spinbutton',{name:'Autonomous AP',exact:true})
  const pay=group.getByRole('button',{name:'Spend 1 AP to Reduce'})
  await expect(parent).toHaveValue('5')
  await tab('Effects')
  await group.locator('summary.source-group-head').click()
  await expect(group.getByLabel('Pay With')).toHaveCount(0)
  await pay.click()
  await expect(parent).toHaveValue('4')
  await own.fill('2')
  await own.blur()
  await expect(group.getByLabel('Pay With')).toBeVisible()
  await group.getByLabel('Pay With').selectOption('own')
  await pay.click()
  await expect(own).toHaveValue('1')
  await page.reload()
  await expect(parent).toHaveValue('4')
  await expect(own).toHaveValue('1')
  await expect(group.locator('..').locator('.group-strength strong')).toHaveText('1')
})

test('Ignore · a Reaction needs an explicit omission before payment and shows its price',async({page})=>{
  const a=example()
  a.sheet.skills=[{id:crypto.randomUUID(),name:'Echo',description:'',total:80,buildPoints:null,function:'Reaction',
    tags:['trigger.on-all','opposition.defend','range.self-only','restriction.if-wounded','unique.ignore'].map(id=>tag(id))}]
  a.play={...emptyPlay(),manualCombat:true}
  a.play.root.ap=2
  await page.goto('/')
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'mara.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createBackup([a]))),
  })
  await page.getByRole('button',{name:'Import',exact:true}).click()
  await page.getByRole('link',{name:'Mara',exact:true}).click()
  await page.getByRole('link',{name:'Combat',exact:true}).click()
  const card=page.locator('.skill-card').filter({hasText:'Echo'})
  await card.locator('.sheet-item > summary').click()
  await card.getByRole('button',{name:/^Use /}).click()
  await page.locator('.roll-dice input').fill('53')
  const dlg=page.getByRole('dialog')
  const pay=dlg.getByRole('button',{name:'Pay Cost'})
  await expect(pay).toBeDisabled()
  await expect(dlg).toContainText('If Wounded −5')
  await dlg.getByRole('button',{name:'Ignore Restrictions'}).click()
  await expect(pay).toBeEnabled()
  await dlg.getByRole('button',{name:'Undo'}).click()
  await expect(pay).toBeDisabled()
  await dlg.getByRole('button',{name:'Ignore Restrictions'}).click()
  await pay.click()
  await expect(dlg).toContainText('22 DoS')
})
