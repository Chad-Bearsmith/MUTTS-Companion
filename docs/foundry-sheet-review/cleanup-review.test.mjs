// Run against the exported mock-up with node --test docs/foundry-sheet-review/cleanup-review.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

test('both cleanup actions restore missing and reduced build-granted Static sources', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mutts-review-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'review.html')
  execFileSync(process.execPath, [fileURLToPath(new URL('./export.mjs', import.meta.url)), path, '--play-review'])
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  for (const action of ['End Scene/Combat', 'End Session']) {
    await t.test(action, async () => {
      const page = await browser.newPage()
      try {
        await page.route('https://review.test/', route => route.fulfill({ path, contentType: 'text/html' }))
        await page.goto('https://review.test/')
        const button = name => page.getByRole('button', { name, exact: true })
        const source = page.locator('.source-row').filter({ hasText: 'Overextended' })
        async function adjust(operation) {
          const group = page.locator('details.effect-card').filter({ has: source })
          if (!await group.evaluate(el => el.open)) await group.locator('summary').click()
          await button('Adjust Overextended').click()
          await page.locator('[name=operation]').selectOption(operation)
          await button('Apply Adjustment').click()
        }
        async function cleanup(confirm) {
          if (action === 'End Session') await button('Build').click()
          await button(action).click()
          await button(confirm ? 'Confirm '+action : 'Cancel').click()
          if (action === 'End Session') {
            if (confirm) await button('Close Dialog').click()
            await button('Effects').click()
          }
        }
        await adjust('remove')
        await cleanup(false)
        assert.equal(await source.count(), 0)
        await cleanup(true)
        assert.equal(await source.locator('.source-value').textContent(), '5')
        await adjust('reduce')
        assert.equal(await source.locator('.source-value').textContent(), '4')
        await cleanup(true)
        assert.equal(await source.count(), 1)
        assert.equal(await source.locator('.source-value').textContent(), '5')
        assert.equal(await page.locator('.source-row').filter({hasText:'Early start'}).count(), 1)
      } finally { await page.close() }
    })
  }
})
