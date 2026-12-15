import { expect, test } from '@playwright/test'

test('Damage, missed Intervals and manual Rest persist offline and reject a stale review', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.getByLabel('Character Name', { exact: true }).fill('Rowan')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await page.getByRole('link', { name: 'Combat', exact: true }).click()
  const damage = page.getByRole('spinbutton', { name: 'Damage Value', exact: true })
  await damage.fill('24')
  await page.reload()
  await expect(damage).toHaveValue('24')
  await damage.fill('-2')
  await damage.press('Tab')
  await expect(damage).toHaveValue('-2')
  await expect(damage).toHaveAttribute('aria-invalid', 'true')
  await damage.fill('28')
  await expect(damage).not.toHaveAttribute('aria-invalid', 'true')

  await page.getByRole('link', { name: 'Build', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Session Notes' })).toHaveCount(0)
  const downtime = page.getByRole('region', { name: 'Downtime' }).getByRole('button')
  await expect(downtime).toHaveText(['Rest', 'Go Without Rest'])
  expect(await downtime.evaluateAll(buttons => new Set(buttons.map(b => b.clientWidth)).size)).toBe(1)
  const other = await context.newPage()
  await other.goto(page.url())
  await other.getByRole('button', { name: 'Rest', exact: true }).click()
  const stale = other.getByRole('dialog', { name: 'Rest' })
  await stale.getByRole('spinbutton', { name: 'Damage Reduction for Rowan', exact: true }).fill('0')

  await page.locator('.build-description summary').click()
  await page.locator('.build-description textarea').fill('Draft survives downtime')
  const miss = page.getByRole('button', { name: 'Go Without Rest', exact: true })
  for (const summary of ['0 → 10', '10 → 20']) {
    await miss.click()
    const dialog = page.getByRole('dialog', { name: 'Go Without Rest' })
    await expect(dialog).toContainText('Static Fatigue ' + summary)
    await dialog.getByRole('button', { name: 'Record Missed Interval' }).click()
    await expect(dialog).toHaveCount(0)
  }
  await expect(page.locator('.build-description textarea')).toHaveValue('Draft survives downtime')
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled()
  await page.reload()
  await expect(page.locator('.build-description textarea')).toHaveValue('Draft survives downtime')
  await stale.getByRole('button', { name: 'Confirm Rest' }).click()
  await expect(stale.getByRole('alert')).toContainText('changed')
  await page.reload()
  await page.getByRole('button', { name: 'Rest', exact: true }).click()
  const rest = page.getByRole('dialog', { name: 'Rest' })
  await expect(rest).toContainText('Fatigue 20 → 0 · Damage Value 28')
  const reduction = rest.getByLabel('Damage Reduction for Rowan', { exact: true })
  await reduction.fill('14')
  await rest.getByRole('button', { name: 'Increase Damage Reduction for Rowan' }).click()
  await expect(rest).toContainText('Damage Value 28 → 13')
  await rest.getByRole('button', { name: 'Confirm Rest' }).click()
  await expect(rest).toHaveCount(0)
  await page.reload()
  await expect(damage).toHaveValue('13')
  await page.getByRole('button', { name: 'Rest', exact: true }).click()
  await expect(rest).toContainText('Fatigue 0 → 0')
  await rest.getByRole('button', { name: 'Decrease Damage Reduction for Rowan' }).click()
  await expect(reduction).toHaveValue('-1')
  await expect(rest).toContainText('Damage Value 13 → 14')
  await rest.getByRole('button', { name: 'Confirm Rest' }).click()
  await expect(damage).toHaveValue('14')
  await page.getByRole('button', { name: 'Rest', exact: true }).click()
  await rest.getByRole('button', { name: 'Critical Success for Rowan' }).click()
  await expect(reduction).toHaveValue('14')
  await expect(rest).toContainText('Damage Value 14 → 0')
  await rest.getByRole('button', { name: 'Cancel' }).click()
  await expect(damage).toHaveValue('14')
  await page.getByRole('button', { name: 'Rest', exact: true }).click()
  await expect(reduction).toHaveValue('0')
  await rest.getByRole('button', { name: 'Critical Success for Rowan' }).click()
  await rest.getByRole('button', { name: 'Confirm Rest' }).click()
  await expect(rest).toHaveCount(0)
  await page.reload()
  await expect(damage).toHaveValue('0')
})

test('portrait Downtime buttons fill one row with equal widths and readable labels', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Character Name', { exact: true }).fill('Rowan')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  const row = page.getByRole('region', { name: 'Downtime' }).locator('.inline-actions')
  await expect(row.getByRole('button')).toHaveText(['Rest', 'Go Without Rest'])
  for (const width of [320, 384, 430, 540]) {
    await page.setViewportSize({ width, height: 824 })
    const { gap, buttons, edges } = await row.evaluate(container => {
      const bounds = container.getBoundingClientRect()
      const buttons = Array.from(container.querySelectorAll('button'), button => {
        const box = button.getBoundingClientRect()
        const label = document.createRange()
        label.selectNodeContents(button)
        return { left: box.left, right: box.right, height: box.height, lines: label.getClientRects().length }
      })
      const [rest, skip] = buttons
      return {
        gap: skip.left - rest.right,
        buttons,
        edges: [rest.left - bounds.left, bounds.right - skip.right],
      }
    })
    for (const button of buttons) {
      expect(button.height).toBeGreaterThanOrEqual(44)
      expect(button.right - button.left).toBeGreaterThanOrEqual(44)
      expect(button.lines).toBe(1)
    }
    for (const edge of edges) expect(Math.abs(edge)).toBeLessThan(1)
    expect(gap).toBeGreaterThanOrEqual(4)
    expect(buttons[0].right - buttons[0].left).toBeCloseTo(buttons[1].right - buttons[1].left, 0)
  }
})
