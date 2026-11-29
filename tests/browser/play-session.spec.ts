import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function enterNumber(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true })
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
    await page.getByRole('group', { name: 'Health', exact: true }).getByLabel('Skill Total').fill('60')
    await page.getByRole('group', { name: 'Stamina', exact: true }).getByLabel('Skill Total').fill('31')
    await page.getByRole('button', { name: 'Save sheet' }).click()
    await expect(page.getByText('Base threshold 4 · End-of-turn retention')).toBeVisible()

    await page.getByRole('button', { name: 'Increase Action Points' }).dblclick()
    await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('2')
    await enterNumber(page, 'Action Points', '8')
    await enterNumber(page, 'Damage Value', '16')
    await page.getByLabel('Defeated', { exact: true }).click()
    await expect(page.getByLabel('Defeated', { exact: true })).toBeChecked()
    await page.getByText('Effective thresholds', { exact: true }).click()
    await enterNumber(page, 'Effective Defeat Threshold', '170')
    await expect(page.getByText('Effective threshold 170')).toBeVisible()
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('16')
    await page.getByText('Improvement (0 pending)', { exact: true }).click()
    await page.getByLabel('Health Improvement').selectOption('pending')
    await expect(page.getByText('Improvement (1 pending)', { exact: true })).toBeVisible()
    const savedUrl = page.url()

    await context.close()
    context = await chromium.launchPersistentContext(profile, options)
    await context.setOffline(true)
    // Chromium can restore the old tab, so use a fresh page for a full navigation.
    page = await context.newPage()
    expect((await page.goto(savedUrl))?.fromServiceWorker()).toBe(true)
    await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('8')
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('16')
    await expect(page.getByLabel('Defeated', { exact: true })).toBeChecked()
    await expect(page.getByText('Effective threshold 170')).toBeVisible()
    await expect(page.getByText('Improvement (1 pending)', { exact: true })).toBeVisible()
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
  await skills.getByLabel('Skill Total (Health)').fill('25')
  await page.getByRole('button', { name: 'Save sheet' }).click()

  await enterNumber(page, 'Action Points', '6')
  await page.getByText('Effects (0)', { exact: true }).click()
  await page.getByLabel('Effect name').fill('Fatigue')
  await page.getByLabel('Static effect').check()
  await page.getByRole('button', { name: 'Add effect' }).click()
  const staticEffect = page.getByRole('group', { name: 'Fatigue · Static Bane' })
  await staticEffect.getByLabel('Source').fill('Travel')
  await staticEffect.getByLabel('Baseline Magnitude').fill('6')
  await staticEffect.getByLabel('Current Magnitude', { exact: true }).fill('3')
  await staticEffect.getByLabel('Current Magnitude', { exact: true }).press('Enter')
  await page.getByLabel('Effect name').fill('Fatigue')
  await page.getByLabel('Static effect').uncheck()
  await page.getByRole('button', { name: 'Add effect' }).click()
  const temporaryEffect = page.getByRole('group', { name: 'Fatigue · Bane', exact: true })
  await temporaryEffect.getByRole('button', { name: 'Increase Current Magnitude' }).click()
  await expect(temporaryEffect.getByLabel('Current Magnitude', { exact: true })).toHaveValue('1')

  await page.getByText('Skill counters (0)', { exact: true }).click()
  await page.getByLabel('Counter name').fill('Uses')
  await page.getByRole('combobox', { name: 'Skill', exact: true }).selectOption({ label: 'Scout' })
  await page.getByLabel('Reset scope').selectOption('Persistent')
  await page.getByRole('button', { name: 'Add counter' }).click()
  await enterNumber(page, 'Count', '3')
  await page.getByText('Improvement (0 pending)', { exact: true }).click()
  await page.getByLabel('Scout Improvement').selectOption('pending')
  await expect(page.getByText('Improvement (1 pending)', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Open Scout sheet' }).click()
  await expect(page.getByText('Parent Action Points 6')).toBeVisible()
  await expect(page.getByLabel('Autonomous AP', { exact: true })).toHaveCount(0)
  await page.getByLabel('Track Autonomous AP').click()
  await enterNumber(page, 'Autonomous AP', '2')
  await enterNumber(page, 'Damage Value', '9')
  await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('9')
  await page.getByRole('link', { name: '← Keeper' }).click()
  await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('0')
  await page.getByText('Session notes and Wealth', { exact: true }).click()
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

    await restored.getByText('Effects (2)', { exact: true }).click()
    const restoredStatic = restored.getByRole('group', { name: 'Fatigue · Static Bane' })
    await expect(restoredStatic.getByLabel('Source')).toHaveValue('Travel')
    await expect(restoredStatic.getByLabel('Baseline Magnitude')).toHaveValue('6')
    await expect(restoredStatic.getByLabel('Current Magnitude', { exact: true })).toHaveValue('3')
    await expect(restored.getByRole('group', { name: 'Fatigue · Bane', exact: true }).getByLabel('Current Magnitude', { exact: true })).toHaveValue('1')
    await restored.getByRole('link', { name: 'Open Scout sheet' }).click()
    await expect(restored.getByLabel('Autonomous AP', { exact: true })).toHaveValue('2')
    await expect(restored.getByLabel('Damage Value', { exact: true })).toHaveValue('9')
    await expect(restored.getByText('Parent Action Points 6')).toBeVisible()
    await restored.getByRole('link', { name: '← Keeper' }).click()
    await restored.getByText('Session notes and Wealth', { exact: true }).click()
    await expect(restored.getByLabel('Wealth', { exact: true })).toHaveValue('20')
    const prompt = restored.waitForEvent('dialog')
    const start = restored.getByRole('button', { name: 'Start new session' }).click()
    const dialog = await prompt
    expect(dialog.message()).toContain('Pending Improvement marks: Scout')
    await dialog.accept()
    await start

    await expect(restored.getByText('Improvement (0 pending)', { exact: true })).toBeVisible()
    await restored.getByText('Skill counters (1)', { exact: true }).click()
    await expect(restored.getByRole('group', { name: 'Uses' }).getByLabel('Count', { exact: true })).toHaveValue('3')
    await expect(restored.getByText('Scout · Persistent')).toBeVisible()
    await expect(restored.getByText('Effects (2)', { exact: true })).toBeVisible()
  } finally {
    await fresh.close()
  }
})
