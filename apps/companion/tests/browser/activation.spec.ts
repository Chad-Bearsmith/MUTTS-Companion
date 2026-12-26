import { test, expect } from '@playwright/test'
import { createBackup } from '@mutts/core/domain/backup'
import { example } from '../activation-fixture'

test('Activated · offline phone, Effects, grouped payment, deployment and movement',async ({page,context})=>{
  const button = (name:string)=>page.getByRole('button',{name,exact:true})
  const link = (name:string)=>page.getByRole('link',{name,exact:true})
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  await page.getByLabel('Import Sheets & Library',{exact:true}).setInputFiles({
    name:'ward.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(createBackup([example()]))),
  })
  await button('Import').click()
  await link('Mara').click()
  await link('Combat').click()
  const dialog = page.locator('dialog.boon-prompt')
  for(const width of [320,1024]){
    await page.setViewportSize({width,height:800})
    const row=page.locator('.skill-heading-card').filter({hasText:'Battle Trance'})
    const stat=(await row.locator('.entry-stat').boundingBox())!
    const control=(await page.getByRole('button',{name:/Boons · Battle Trance/}).boundingBox())!
    expect(control.x).toBeGreaterThanOrEqual(stat.x+stat.width-1)
    expect(control.width).toBe(44)
  }
  await page.getByRole('button',{name:/Boons · Battle Trance/}).click()
  for (const box of await dialog.getByRole('checkbox').all()) await box.check()
  await button('Spend 2 AP & Activate').click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('Action Points',{exact:true})).toHaveValue('1')
  await link('Effects').click()
  const source=page.locator('.condition-card').filter({hasText:'Battle Trance'}).first()
  await page.locator('.source-group').filter({has:source}).locator('summary').first().click()
  await source.locator('summary').click()
  await source.getByRole('checkbox').first().click()
  await button('Inactivate').click()
  await expect(source.getByLabel('Current Magnitude',{exact:true})).toBeDisabled()
  await source.getByRole('checkbox').first().click()
  await expect(button('Spend 2 AP & Activate')).toBeDisabled()
  await dialog.getByText('Cancel').click()
  await link('Combat Tracker').click()
  await button('Add Characters').click()
  await button('Add to Combat').click()
  const zone=page.getByLabel('Zone for Mara')
  await zone.selectOption('2')
  await dialog.getByRole('checkbox').first().check()
  await button('Confirm Deployment').click()
  await expect(zone).toHaveValue('2')
  await zone.selectOption('3')
  await expect(zone).toHaveValue('3')
  await link('Mara').click()
  await expect(page.getByRole('button',{name:/Boons · Battle Trance/})).toContainText('0/2')
  await expect(page.getByRole('button',{name:/Boons · Ember Ward/})).toContainText('1/2')
})
