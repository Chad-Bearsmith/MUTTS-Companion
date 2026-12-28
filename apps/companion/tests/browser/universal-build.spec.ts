import {waitForBuildSave} from './sheet-actions'
import { expect, test } from '@playwright/test'

test('Universal BP steppers align right without a duplicate total and allow blank values', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.getByLabel('Character Name', { exact: true }).fill('Rowan')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.setViewportSize({width:360,height:800})
  for(const name of ['Health','Stamina']){
    const row=page.getByRole('group',{name,exact:true})
    await expect(row.getByRole('checkbox',{name:'Mark '+name+' for Improvement in Build',exact:true})).toHaveCount(1)
    const bp=row.getByLabel('Build Points',{exact:true})
    const plus=row.getByRole('button',{name:'Increase Build Points'})
    const minus=row.getByRole('button',{name:'Decrease Build Points'})
    await bp.fill('30')
    await plus.click()
    await expect(bp).toHaveValue('31')
    await expect(row).not.toContainText('Base Total')
    for(const width of [320,360,1280]){
      await page.setViewportSize({width,height:800})
      const box=(await row.boundingBox())!, edge=(await plus.boundingBox())!
      expect(Math.abs(box.x+box.width-edge.x-edge.width)).toBeLessThan(2)
    }
    await page.setViewportSize({width:360,height:800})
    await expect(bp).toHaveCSS('text-align','center')
    expect((await plus.boundingBox())!.width).toBeGreaterThanOrEqual(30)
    await minus.click()
    await expect(bp).toHaveValue('30')
    await bp.fill('0')
    await expect(minus).toBeDisabled()
    await bp.fill('')
    await expect(bp).toHaveValue('')
  }
  await waitForBuildSave(page)
})
