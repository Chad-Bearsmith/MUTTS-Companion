import { test, expect } from '@playwright/test'
import { createBackup } from '@mutts/core/domain/backup'
import { emptyPlay } from '@mutts/core/domain/play'
import { example, tag } from '../activation-fixture'
import { environmentalEffect } from '../../src/library/environment'

test('Disable and Inactivate on an offline phone · spend once and resume without Fortune',async ({page,context})=>{
  const a=example()
  const id=crypto.randomUUID()
  a.sheet.skills=[{id,name:'Jab',description:'',total:75,buildPoints:null,function:'Action',
    tags:[tag('effect.attack'),tag('damage.fire'),tag('range.any')]}]
  a.play=emptyPlay()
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
