import { openTextFiles } from './sheet-actions'
import { expect, test } from '@playwright/test'

// Skill Rules → Independent Skills and Unique Tags → Shared / Shared Only.
test('shared cards use the parent editor and one Improvement mark across two Independents', async ({page}) => {
  await page.goto('/')
  await page.getByLabel('Import TXT Sheets', {exact:true}).setInputFiles({
    name:'keeper.txt', mimeType:'text/plain', buffer:Buffer.from([
      'Keeper', '• 50 Health', '• 50 Stamina',
      '• 60 Signal [Action] – [Move] [Shared] [2 Charges] [Self]',
      '• 50 Ward [Passive] – Magnitude 5 [Regenerate] [Shared Only]',
      '• 50 Scout [Independent]', '• 50 Sentry [Independent]',
    ].join('\n')),
  })
  await openTextFiles(page)
  await page.getByRole('combobox',{name:'Sheet Type',exact:true}).selectOption('character')
  await page.getByRole('button',{name:'Import 1 Sheet',exact:true}).click()
  const link = (name: string) => page.getByRole('link',{name,exact:true})
  await link('Keeper').click()
  await link('Combat').click()
  const mark = page.getByRole('checkbox',{name:'Mark Signal for Improvement'})
  await expect(mark).not.toBeChecked()
  await expect(page.locator('.entry-title').filter({hasText:'Ward'})).toHaveCount(0)
  for (const name of ['Scout','Sentry']) {
    await link('Independent').click()
    await link('Open '+name+' Sheet').click()
    await expect(page.locator('.entry-title').filter({hasText:'Ward'})).toBeVisible()
    if(name==='Scout') await mark.click()
    await expect(mark).toBeChecked()
    const row=page.locator('.skill-card').filter({has:mark})
    await row.locator('summary').click()
    await expect(row.getByRole('link',{name:'Edit Skill · Signal'})).not.toHaveAttribute('href', /\/independent\//)
    await link('← Keeper').click()
    await link('Combat').click()
    await expect(mark).toBeChecked()
  }
})

// Independent Skills · Flaws are edited on the parent, with a separate Bane on each recipient.
test('Inherited Only is visible on Independent play sheets and opens the parent editor offline',async({page,context})=>{
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state','ready')
  await context.setOffline(true)
  await page.getByLabel('Import TXT Sheets',{exact:true}).setInputFiles({
    name:'Keeper.txt',mimeType:'text/plain',buffer:Buffer.from([
      'Keeper','• 50 Health','• 50 Stamina','• 50 Scout [Independent]','• 50 Sentry [Independent]',
      '• Bond [Flaw] [Inherited] – Magnitude 5 [Hinder Initiative]',
      '• Fracture [Flaw] [Inherited Only] – Magnitude 5 [Hinder Initiative]',
      '• Split [Flaw] [5 When Success] – Magnitude 0 [Hinder Initiative]',
    ].join('\n')),
  })
  await openTextFiles(page)
  await page.getByRole('combobox',{name:'Sheet Type',exact:true}).selectOption('character')
  await page.getByRole('button',{name:'Import 1 Sheet'}).click()
  const link=(name:string)=>page.getByRole('link',{name,exact:true})
  await link('Keeper').click()
  await link('Flaws').click()
  const title=(text:string)=>page.locator('.entry-title').filter({hasText:text})
  await expect(title('Bond')).toBeVisible()
  await expect(title('Fracture')).toHaveCount(0)
  await title('Split').click()
  await expect(page.locator('.skill-facts:visible')).toContainText('Static Magnitude 0')
  await expect(page.locator('.skill-modifiers:visible')).toHaveCount(0)
  for (const who of ['Scout','Sentry']){
    await link('Independent').click()
    await link('Open '+who+' Sheet').click()
    await link('Flaws').click()
    await expect(title('Bond')).toBeVisible()
    await expect(title('Split')).toHaveCount(0)
    await title('Fracture').click()
    await expect(link('Edit Flaw · Fracture')).toHaveAttribute('href',/\/build\//)
    await expect(link('Edit Flaw · Fracture')).not.toHaveAttribute('href',/\/independent\//)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await link('← Keeper').click()
  }
})
