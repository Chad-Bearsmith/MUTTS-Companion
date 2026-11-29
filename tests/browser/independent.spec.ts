import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('Independent sheets keep their own Skills and Flaws through offline play and backup restore', async ({ page, context, browser }) => {
  await page.goto('/')
  await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
  await page.getByRole('textbox', { name: 'Character name' }).fill('Keeper')
  await page.getByRole('button', { name: 'Create character' }).click()
  await page.getByRole('group', { name: 'Health', exact: true }).getByLabel('Build Points').fill('150')
  const skills = page.getByRole('region', { name: 'Skills', exact: true })
  for (const [name, total] of [['Scout', '75'], ['Sentry', '84']]) {
    await skills.getByRole('button', { name: 'Add Skill' }).click()
    const skill = skills.locator(':scope > details').last()
    await skill.getByLabel('Skill name').fill(name)
    await skill.getByLabel('Function').selectOption('Independent')
    await skill.getByLabel('Build Points').fill(total)
  }
  await page.getByRole('button', { name: 'Save sheet' }).click()
  await page.getByRole('link', { name: 'Open Scout sheet' }).click()
  await expect(page.getByRole('heading', { name: 'Scout', exact: true })).toBeVisible()
  await expect(page.getByText('25', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Stamina' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Open Build' }).click()
  await page.getByLabel('Creation Flaw BP allowance').fill('75')
  await skills.getByRole('button', { name: 'Add Skill' }).click()
  const strike = skills.locator(':scope > details').last()
  await strike.getByLabel('Skill name').fill('IndependentCounterattack')
  await strike.getByLabel('Build Points', { exact: true }).fill('80')
  await expect(strike.getByLabel('Function').locator('option', { hasText: 'Independent' })).toHaveCount(0)
  for (const [label, category] of [['Attack', 'Effect'], ['Bludgeoning', 'Damage'], ['0', 'Range']]) {
    await strike.getByRole('button', { name: 'Add Custom Tag', exact: true }).click()
    const tag = strike.getByRole('group', { name: 'Tag', exact: true }).last()
    await tag.getByLabel('Name', { exact: true }).fill(label)
    await tag.getByLabel('Category').selectOption(category)
    await tag.getByLabel('Cost').fill('0')
  }
  await skills.getByRole('button', { name: 'Add Skill' }).click()
  const passive = skills.locator(':scope > details').last()
  await passive.getByLabel('Skill name').fill('Steady footing')
  await passive.getByLabel('Function').selectOption('Passive')
  await passive.getByLabel('Build Points').fill('40')

  const flaws = page.getByRole('region', { name: 'Flaws', exact: true })
  await flaws.getByRole('button', { name: 'Add Flaw' }).click()
  await flaws.getByLabel('Flaw name').fill('Lethargic')
  await flaws.getByLabel('Static Magnitude').fill('10')
  await flaws.getByRole('button', { name: 'Add Custom Bane Tag', exact: true }).click()
  await flaws.getByLabel('Name', { exact: true }).fill('Amplify Fatigue')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.getByRole('button', { name: 'Save sheet' }).click()
  await expect(page.getByRole('heading', { name: 'Play', exact: true })).toBeVisible()

  await context.setOffline(true)
  expect((await page.reload())?.fromServiceWorker()).toBe(true)
  await expect(page.getByText('Creation Flaw BP allowance 75')).toBeVisible()
  await expect(page.getByText('Lethargic [Flaw] – Magnitude 10 [Amplify Fatigue]')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  await page.getByRole('link', { name: '← Keeper' }).click()
  await expect(page.getByText('150', { exact: true })).toBeVisible()
  await expect(page.getByText(/IndependentCounterattack/)).toHaveCount(0)
  await page.getByRole('link', { name: 'Open Sentry sheet' }).click()
  await expect(page.getByText('34', { exact: true })).toBeVisible()
  await expect(page.getByText(/Lethargic/)).toHaveCount(0)
  await page.getByRole('link', { name: '← Keeper' }).click()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  const buffer = await readFile(await (await download).path())
  const fresh = await browser.newContext({ viewport: { width: 360, height: 800 } })
  try {
    const restored = await fresh.newPage()
    await restored.goto(new URL(page.url()).origin)
    await restored.getByLabel('Restore from a JSON backup').setInputFiles({
      name: 'mutts-character.json', mimeType: 'application/json', buffer,
    })
    await restored.getByRole('button', { name: 'Restore backup', exact: true }).click()
    await restored.getByRole('link', { name: 'Keeper', exact: true }).click()
    await restored.getByRole('link', { name: 'Open Scout sheet' }).click()
    await expect(restored.getByText('25', { exact: true })).toBeVisible()
    await expect(restored.getByText('70 IndependentCounterattack [Action] – [Attack] [Bludgeoning] [0]')).toBeVisible()
    await expect(restored.getByText('Steady footing [Passive] – Magnitude 6')).toBeVisible()
    await expect(restored.getByText('Lethargic [Flaw] – Magnitude 10 [Amplify Fatigue]')).toBeVisible()
  } finally {
    await fresh.close()
  }
})
