import { openTextFiles } from './sheet-actions'
import { test, expect } from '@playwright/test'
import { createBackup } from '@mutts/core/domain/backup'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet, type Skill } from '@mutts/core/domain/sheet'
import { tag } from '../activation-fixture'
import { prepareCombatUse } from '../../src/library/fdos'
import { paySkill } from '../../src/library/skill-use'
import { fresh } from '../../src/library/stunting'

for (const effect of ['Support', 'Defend', 'Oppose'])
  test('Manual ' + effect, async ({ page }) => {
    await page.goto('/')
    await page
      .getByLabel('Import TXT Sheets', { exact: true })
      .setInputFiles({
        name: 'Probe.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'Probe\n50 Health\n50 Stamina\n75 Echo [Reaction] [On All] [' + effect + '] [Self Only]',
        ),
      })
    await openTextFiles(page)
    await page.getByRole('combobox', { name: 'Sheet Type', exact: true }).selectOption('character')
    await page.getByRole('button', { name: 'Import 1 Sheet', exact: true }).click()
    await page.getByRole('link', { name: 'Probe', exact: true }).click()
    await page.getByRole('link', { name: 'Combat', exact: true }).click()
    const ap = page.getByLabel('Action Points', { exact: true })
    await ap.fill('2')
    const card = page.locator('.skill-card').filter({ hasText: 'Echo' })
    await card.locator('.sheet-item > summary').click()
    await card.getByRole('button', { name: /^Use / }).click()
    await page.locator('.roll-dice input').fill('38')
    const dlg = page.getByRole('dialog')
    await dlg.getByRole('button', { name: 'Pay Cost' }).click()
    await expect(ap).toHaveValue('1')
    const record = dlg.getByRole('button', {
      name: effect === 'Support' ? 'Record Support' : 'Record Opposition',
    })
    await expect(record).toBeEnabled()
    await record.click()
    await expect(dlg).toHaveCount(0)
    await expect(ap).toHaveValue('1')
  })

test('An old paid delayed Boon can be recorded once after offline restore', async ({ page, context }) => {
  const id = crypto.randomUUID(),
    now = new Date().toISOString()
  const s: Skill = {
    id: crypto.randomUUID(),
    name: 'Echo',
    function: 'Action',
    description: '',
    total: 60,
    buildPoints: null,
    tags: [
      tag('effect.bolster'),
      { ...tag('boon.delayed-n-x', { N: '1', X: 'Regenerate' }), nestedTag: tag('boon.regenerate') },
      tag('range.self'),
    ],
  }
  const sheet = { ...emptySheet(), skills: [s] },
    start = emptyPlay()
  start.root.ap = 2
  const prepared = prepareCombatUse(s, fresh(), '', 60, [id])
  const play = paySkill(
    start,
    prepared.skill,
    undefined,
    'ap',
    'parent',
    prepared.combat,
    undefined,
    crypto.randomUUID(),
    undefined,
    'Ordinary',
    { sheet, entry: { mode: 'Ordinary', raw: 35 }, base: 60, ignored: [] },
    [id],
  )
  // The older receipt saved the recipient without an output or scheduling details.
  const use = play.root.skillUses![0]
  use.options = []
  delete use.combat!.delays
  const backup = createBackup([
    { id, name: 'Mara', createdAt: now, updatedAt: now, revision: 1, sheet, play },
  ])
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.getByLabel('Import Sheets & Library', { exact: true }).setInputFiles({
    name: 'old.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('link', { name: 'Mara', exact: true }).click()
  await page.getByRole('link', { name: 'Combat', exact: true }).click()
  const card = page.locator('.skill-card').filter({ hasText: 'Echo' })
  await card.locator('.sheet-item > summary').click()
  await card.getByRole('button', { name: /^1 pending use/ }).click()
  await page.locator('.pending-list button').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('no saved effect details')
  await dialog.getByRole('button', { name: 'Record Success' }).click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('Action Points', { exact: true })).toHaveValue('1')
  await card.locator('.sheet-item > summary').click()
  await expect(card.getByRole('button', { name: /pending use/ })).toHaveCount(0)
  await expect(card).toContainText('Manual result · Success')
})
