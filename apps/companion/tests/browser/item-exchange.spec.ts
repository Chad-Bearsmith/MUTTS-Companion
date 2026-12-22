import { expect, test } from '@playwright/test'
import { waitForBuildSave } from './sheet-actions'

test('Skill and Flaw copies survive offline Build saves, cancel and repeated file selection', async ({ page, context }) => {
  await page.setViewportSize({width:320, height:740})
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.getByLabel('Character Name').fill('Rowan')
  await page.getByRole('button', {name:'Create', exact:true}).click()
  for (const [kind, name] of [['Skill','Duel'], ['Flaw','Rival']]) {
    if (kind === 'Flaw') await page.getByRole('button', {name:/^Flaws ·/}).click()
    const button = (name:string) => page.getByRole('button', {name, exact:true})
    await button('Add ' + kind).click()
    await page.getByLabel(kind + ' Name', {exact:true}).fill(name)
    await waitForBuildSave(page)
    await button('Export ' + kind + ' · ' + name).click()
    const download = page.waitForEvent('download')
    await button('Export ' + kind).click()
    const path = await (await download).path()
    const dialog = page.getByRole('dialog')
    for (const action of ['Cancel','Import ' + kind]) {
      const picker = page.waitForEvent('filechooser')
      await button('Import ' + kind + 's').click()
      await (await picker).setFiles(path)
      await expect(dialog).toContainText('Matching names')
      await dialog.getByRole('button',{name:action,exact:true}).click()
    }
    await waitForBuildSave(page)
    await page.reload()
    if (kind === 'Flaw') await page.getByRole('button',{name:/^Flaws ·/}).click()
    await expect(button('Export ' + kind + ' · ' + name)).toHaveCount(2)
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
