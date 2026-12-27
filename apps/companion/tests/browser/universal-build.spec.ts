import {waitForBuildSave} from './sheet-actions'
import { expect, test } from '@playwright/test'

test('Universal BP steppers preserve an empty entry and show Base Total on a phone', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.getByLabel('Character Name', { exact: true }).fill('Rowan')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.setViewportSize({width:360,height:800})
  for(const name of ['Health','Stamina']){
    const row=page.getByRole('group',{name,exact:true})
    const bp=row.getByLabel('Build Points',{exact:true})
    const plus=row.getByRole('button',{name:'Increase Build Points'})
    const minus=row.getByRole('button',{name:'Decrease Build Points'})
    await bp.fill('30')
    await plus.click()
    await expect(bp).toHaveValue('31')
    await expect(row.locator('.build-base-total')).toHaveText('31Base Total')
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
