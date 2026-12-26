// Run with node --test apps/foundry/tests/browser/wealth-layout.mjs.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { fileURLToPath, URL } from 'node:url'
import { chromium } from 'playwright'

test('Wealth displays six digits and keeps both buttons beside longer balances', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mutts-wealth-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'sheet.html')
  const exporter = fileURLToPath(new URL('../../../../docs/foundry-sheet-review/export.mjs', import.meta.url))
  execFileSync(process.execPath, [exporter, path, '--wealth-review'])
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.route('https://sheet.test/', route => route.fulfill({ path, contentType: 'text/html' }))
  await page.goto('https://sheet.test/')
  const field = page.getByRole('spinbutton', { name: 'Wealth', exact: true })
  for (const width of [1280, 770, 520, 360]) {
    await page.setViewportSize({ width, height: 900 })
    const resources = await page.locator('.meter .typed-resource input').evaluateAll(fields =>
      fields.map(field => ({ size: globalThis.getComputedStyle(field).fontSize, suffix: field.parentElement.textContent.trim() })))
    assert.equal(resources.length, 3)
    assert.equal(new Set(resources.map(field => field.size)).size, 1)
    assert.equal(resources[2].suffix, '')
    for (const value of ['123456', String(Number.MAX_SAFE_INTEGER)]) {
      await field.fill(value)
      assert.equal(await field.getAttribute('title'), value)
      const layout = await field.evaluate(input => {
        const row = input.closest('.count-line')
        const label = input.parentElement.getBoundingClientRect()
        const [minus, plus] = [...row.querySelectorAll('button')].map(b => b.getBoundingClientRect())
        const style = globalThis.getComputedStyle(input)
        const ctx = input.ownerDocument.createElement('canvas').getContext('2d')
        ctx.font = style.font
        return {
          fits: ctx.measureText(input.value).width <= input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
          sameRow: minus.right <= label.left && label.right <= plus.left && Math.abs(minus.top - plus.top) < 1 && style.textAlign === 'center',
          overflow: row.scrollWidth > row.clientWidth,
        }
      })
      if (value === '123456') assert.ok(layout.fits)
      assert.ok(layout.sameRow)
      assert.equal(layout.overflow, false)
    }
  }
})
