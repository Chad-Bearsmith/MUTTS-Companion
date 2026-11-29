import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function enterNumber(page: Page, label: string, value: string) {
  const input = page.getByRole('spinbutton', { name: label, exact: true })
  await input.fill(value)
  await input.press('Enter')
}

async function create(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'Character name' }).fill(name)
  await page.getByRole('button', { name: 'Create character' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}

test('a simple character reopens after browser restart with pending Improvement and offline rules help', async ({ baseURL }) => {
  const profile = await mkdtemp(join(tmpdir(), 'mutts-session-'))
  const options = { executablePath: process.env.MUTTS_CHROMIUM_PATH, viewport: { width: 360, height: 800 } }
  let context = await chromium.launchPersistentContext(profile, options)
  try {
    let page = context.pages()[0]
    await page.goto(baseURL ?? '')
    await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
    await context.setOffline(true)
    await create(page, 'Rowan')
    await page.getByRole('group', { name: 'Health', exact: true }).getByLabel('Build Points').fill('60')
    await page.getByRole('group', { name: 'Stamina', exact: true }).getByLabel('Build Points').fill('31')
    await page.getByRole('button', { name: 'Save sheet' }).click()
    await expect(page.getByText('Action Point Threshold 4', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Increase Action Points' }).dblclick()
    await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('2')
    await enterNumber(page, 'Action Points', '8')
    await enterNumber(page, 'Damage Value', '16')
    await page.getByText('Defeated', { exact: true }).click()
    await expect(page.getByRole('checkbox', { name: 'Defeated', exact: true })).not.toBeChecked()
    await page.getByRole('checkbox', { name: 'Defeated', exact: true }).click()
    await expect(page.getByRole('checkbox', { name: 'Defeated', exact: true })).toBeChecked()
    await page.getByRole('link', { name: 'Open Build', exact: true }).click()
    await page.getByText('Optional override settings', { exact: true }).click()
    await page.getByLabel('Defeat Threshold override', { exact: true }).fill('170')
    await page.getByRole('button', { name: 'Save sheet' }).click()
    await expect(page.getByText('Defeat Threshold 170 · Override', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('16')
    await page.getByRole('checkbox', { name: 'Mark Health for Improvement', exact: true }).click()
    await expect(page.getByRole('checkbox', { name: 'Mark Health for Improvement', exact: true })).toBeChecked()
    const savedUrl = page.url()

    await context.close()
    context = await chromium.launchPersistentContext(profile, options)
    await context.setOffline(true)
    // Chromium can restore the old tab, so use a fresh page for a full navigation.
    page = await context.newPage()
    expect((await page.goto(savedUrl))?.fromServiceWorker()).toBe(true)
    await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('0')
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('16')
    await expect(page.getByLabel('Defeated', { exact: true })).toBeChecked()
    await expect(page.getByText('Defeat Threshold 170 · Override', { exact: true })).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Mark Health for Improvement', exact: true })).toBeChecked()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await page.getByRole('link', { name: 'Rules & help' }).click()
    await expect(page.getByRole('heading', { name: 'Action Points', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Damage and Defeat', exact: true })).toBeVisible()
  } finally {
    await context.close()
    await rm(profile, { force: true, recursive: true })
  }
})

test('a complex sheet keeps effects, Uses, and Independent AP separate and restores offline', async ({ page, context, browser }) => {
  await page.goto('/')
  await expect(page.getByText('Ready offline', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await create(page, 'Keeper')
  const skills = page.getByRole('region', { name: 'Skills', exact: true })
  await skills.getByRole('button', { name: 'Add Skill' }).click()
  await skills.getByLabel('Skill name').fill('Scout')
  await skills.getByLabel('Function').selectOption('Independent')
  await skills.getByLabel('Build Points').fill('75')
  await page.getByRole('group', { name: 'Health', exact: true }).getByLabel('Build Points').fill('60')
  await page.getByRole('group', { name: 'Stamina', exact: true }).getByLabel('Build Points').fill('31')
  await page.getByLabel('Choose character art', { exact: true }).setInputFiles({
    name: 'character.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP47+DwHwAGQAJ/VqQvJQAAAABJRU5ErkJggg==', 'base64'),
  })
  await expect(page.getByRole('img', { name: 'Character art preview', exact: true })).toBeVisible()
  await skills.getByRole('button', { name: 'Add counter', exact: true }).click()
  await skills.getByLabel('Counter name').fill('Uses')
  await skills.getByLabel('Reset scope').selectOption('Persistent')
  await page.getByRole('button', { name: 'Save sheet' }).click()

  await enterNumber(page, 'Action Points', '6')
  await page.getByText('Static Banes', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Static Bane', exact: true }).selectOption({ label: 'Fatigue' })
  await page.getByRole('button', { name: 'Add Static Bane', exact: true }).click()
  const staticEffect = page.getByRole('group', { name: 'Fatigue', exact: true })
  await staticEffect.getByLabel('Source').fill('Travel')
  await staticEffect.getByLabel('Baseline Magnitude').fill('6')
  await staticEffect.getByLabel('Current Magnitude', { exact: true }).fill('3')
  await staticEffect.getByLabel('Current Magnitude', { exact: true }).press('Enter')
  await page.getByText('Banes', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Bane', exact: true }).selectOption({ label: 'Hinder' })
  await page.getByRole('button', { name: 'Add Bane', exact: true }).click()
  const temporaryEffect = page.getByRole('group', { name: 'Hinder', exact: true })
  await temporaryEffect.getByRole('button', { name: 'Increase Current Magnitude' }).click()
  await expect(temporaryEffect.getByLabel('Current Magnitude', { exact: true })).toHaveValue('2')
  await expect(page.getByText('Defeat Threshold 165', { exact: true })).toBeVisible()
  await expect(page.getByText('−3 Fatigue · Travel · Additional', { exact: true })).toHaveCount(2)

  await skills.getByText('25 Scout [Independent]', { exact: true }).click()
  await enterNumber(page, 'Count', '3')
  await page.getByRole('checkbox', { name: 'Mark Scout for Improvement', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Mark Scout for Improvement', exact: true })).toBeChecked()

  await page.getByRole('link', { name: 'Open Scout sheet' }).click()
  await expect(page.getByText('Parent Action Points 6')).toBeVisible()
  await expect(page.getByLabel('Autonomous AP', { exact: true })).toHaveCount(0)
  await page.getByLabel('Track Autonomous AP').click()
  await enterNumber(page, 'Autonomous AP', '2')
  await enterNumber(page, 'Damage Value', '9')
  await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('9')
  await page.getByRole('link', { name: '← Keeper' }).click()
  await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('0')
  await enterNumber(page, 'Wealth', '20')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export character' }).click()
  const buffer = await readFile(await (await download).path())
  const fresh = await browser.newContext({ viewport: { width: 360, height: 800 } })
  try {
    const restored = await fresh.newPage()
    await restored.goto(new URL(page.url()).origin)
    await expect(restored.getByText('Ready offline', { exact: true })).toBeVisible()
    await fresh.setOffline(true)
    await restored.getByLabel('Restore from a JSON backup').setInputFiles({
      name: 'mutts-character.json', mimeType: 'application/json', buffer,
    })
    await restored.getByRole('button', { name: 'Restore backup', exact: true }).click()
    await restored.getByRole('link', { name: 'Keeper', exact: true }).click()
    await expect(restored.getByRole('img', { name: 'Art for Keeper', exact: true })).toBeVisible()

    await restored.getByText('Static Banes (1)', { exact: true }).click()
    await restored.getByText('Banes (1)', { exact: true }).click()
    const restoredStatic = restored.getByRole('group', { name: 'Fatigue', exact: true })
    await expect(restoredStatic.getByLabel('Source')).toHaveValue('Travel')
    await expect(restoredStatic.getByLabel('Baseline Magnitude')).toHaveValue('6')
    await expect(restoredStatic.getByLabel('Current Magnitude', { exact: true })).toHaveValue('3')
    await expect(restored.getByRole('group', { name: 'Hinder', exact: true }).getByLabel('Current Magnitude', { exact: true })).toHaveValue('2')
    await restored.getByRole('link', { name: 'Open Scout sheet' }).click()
    await expect(restored.getByLabel('Autonomous AP', { exact: true })).toHaveValue('2')
    await expect(restored.getByLabel('Damage Value', { exact: true })).toHaveValue('9')
    await expect(restored.getByText('Parent Action Points 6')).toBeVisible()
    await restored.getByRole('link', { name: '← Keeper' }).click()
    await expect(restored.getByRole('spinbutton', { name: 'Wealth', exact: true })).toHaveValue('20')
    await restored.getByRole('button', { name: 'End Scene/Combat', exact: true }).click()
    const scene = restored.getByRole('group', { name: 'Confirm scene cleanup', exact: true })
    await expect(scene.getByText(/Remove 1 temporary condition/)).toBeVisible()
    await scene.getByRole('button', { name: 'Cancel cleanup', exact: true }).click()
    await expect(restored.getByText('Banes (1)', { exact: true })).toBeVisible()
    await restored.getByRole('button', { name: 'End Session', exact: true }).click()
    const prompt = restored.getByRole('group', { name: 'Confirm session cleanup', exact: true })
    await expect(prompt.getByText('Scout', { exact: true })).toBeVisible()
    const confirm = prompt.getByRole('button', { name: 'Confirm End Session', exact: true })
    await expect(confirm).toBeDisabled()
    await prompt.getByLabel('Also end the current scene or combat', { exact: true }).check()
    await prompt.getByLabel('I reviewed and recorded the marked Improvements', { exact: true }).check()
    await confirm.click()

    await expect(restored.getByRole('checkbox', { name: 'Mark Scout for Improvement', exact: true })).not.toBeChecked()
    await restored.getByText('25 Scout [Independent]', { exact: true }).click()
    await expect(restored.getByRole('group', { name: 'Uses' }).getByLabel('Count', { exact: true })).toHaveValue('3')
    await expect(restored.getByText('Scout · Persistent')).toBeVisible()
    await restored.getByText('Static Banes (1)', { exact: true }).click()
    await expect(restored.getByRole('group', { name: 'Fatigue', exact: true }).getByLabel('Current Magnitude', { exact: true })).toHaveValue('6')
    await expect(restored.getByText('Banes', { exact: true })).toBeVisible()
    await expect(restored.getByRole('group', { name: 'Hinder', exact: true })).toHaveCount(0)
  } finally {
    await fresh.close()
  }
})
