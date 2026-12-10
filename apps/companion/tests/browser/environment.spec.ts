import { expect, test } from '@playwright/test'

test('a paid Remove use resumes offline and reduces the zone for all occupants', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page
    .getByLabel('Import TXT Sheets', { exact: true })
    .setInputFiles({
      name: 'hound.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Stone Hound\n• 50 Health\n• 45 Stamina\n• 55 Dispel [Action] – [Remove Bane] [1]'),
    })
  await page.getByRole('combobox', { name: 'Sheet Type', exact: true }).selectOption('enemy')
  await page.getByRole('button', { name: 'Import 1 Sheet' }).click()
  await page.getByRole('link', { name: 'Combat Tracker', exact: true }).click()
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('Add Enemies').click()
  await page.getByLabel('Quantity').fill('2')
  await btn('Add to Combat').click()
  await btn('Add Environmental Zone').click()
  await page.getByLabel('Zone Name').fill('Cursed Ground')
  await btn('Add to Encounter').click()
  await page.getByLabel('Combat Zone 2', { exact: true }).click()
  await expect(page.getByLabel('Combat Zone 2', { exact: true })).toBeChecked()
  await page.getByLabel('Interactible').click()
  await expect(page.getByLabel('Interactible')).toBeChecked()
  await btn('Add Bane').click()
  await page.getByRole('combobox', { name: 'Bane', exact: true }).selectOption('condition.bane.fatigue')
  await page.getByLabel('Magnitude', { exact: true }).fill('5')
  await btn('Add Bane').click()
  await expect(btn('Decrease Fatigue')).toBeVisible()
  await page.getByRole('link', { name: '← Combat Tracker' }).click()
  for (const name of ['Stone Hound 1', 'Stone Hound 2']) {
    const box = page.getByLabel('Zone for ' + name)
    await expect(box.locator('option').first()).toHaveText('—')
    await box.selectOption('2')
    await expect(page.getByRole('article', { name, exact: true })).toContainText('Fatigue 5')
  }
  await page.getByRole('link', { name: 'Stone Hound 1', exact: true }).click()
  const ap = page.locator('.play-sheet').getByRole('spinbutton', { name: 'Action Points', exact: true })
  await ap.fill('2')
  await ap.blur()
  const card = page
    .locator('.skill-card')
    .filter({ has: page.locator('.entry-title', { hasText: 'Dispel' }) })
  await card.locator('.sheet-item > summary').click()
  await btn('Use Skill').click()
  await btn('Pay Cost').click()
  await btn('Resolve Later').click()
  await page.reload()
  await card.locator('.sheet-item > summary').click()
  await btn('Resolve Effect').click()
  await page
    .getByRole('combobox', { name: 'Recipient', exact: true })
    .selectOption({ label: 'Cursed Ground' })
  await page.getByLabel('Final DoS').fill('21')
  await expect(card).toContainText('5 → 0')
  await btn('Apply Reduction').click()
  await expect(card.getByRole('status')).toContainText('Cursed Ground · Fatigue · 5 → 0')
  await expect(ap).toHaveValue('1')
  await page.getByRole('link', { name: '← Combat Tracker' }).click()
  await expect(page.locator('.combat-row')).not.toContainText(['Fatigue', 'Fatigue'])
  await btn('Remove Cursed Ground from Encounter').click()
  await expect(page.getByRole('link', { name: 'Cursed Ground' })).toHaveCount(0)
  await btn('Add Environmental Zone').click()
  await page
    .getByRole('combobox', { name: 'Environmental Zone', exact: true })
    .selectOption({ label: 'Cursed Ground' })
  await btn('Add to Encounter').click()
  await expect(page.getByLabel('Combat Zone 2', { exact: true })).toBeChecked()
})
