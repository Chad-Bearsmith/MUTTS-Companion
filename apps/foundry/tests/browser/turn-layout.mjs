import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { chromium } from 'playwright'

test('End of Turn stays centered and the carousel pin scales opposite Initiative', async t => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  // Carolingian UI 4.6.11 scales the 40×24 Initiative field around its top left.
  await page.setContent(`<dialog open class="mutts-prompt mutts-end-turn-prompt">End of Turn</dialog>
    <div id="combat-popout"><div class="combatant" style="position:relative">
      <input style="box-sizing:border-box;position:absolute;top:1px;left:1px;width:40px;height:24px;
        transform:scale(var(--carousel-scale));transform-origin:top left">
      <button class="mutts-zone icon mz-pin">2</button>
    </div></div>`)
  for (const name of ['mutts', 'play-sheet']) {
    await page.addStyleTag({path:fileURLToPath(new URL('../../public/'+name+'.css',import.meta.url))})
  }
  for (const scale of [0.7, 1, 1.25]) {
    const errors = await page.evaluate(scale => {
      const row = globalThis.document.querySelector('.combatant')
      row.style.setProperty('--carousel-scale', scale)
      row.style.width = (88 * scale - 2) + 'px'
      const portrait = row.getBoundingClientRect()
      const pin = row.querySelector('button').getBoundingClientRect()
      const initiative = row.querySelector('input').getBoundingClientRect()
      const dialog = globalThis.document.querySelector('dialog')
      dialog.style.height = (scale * 320) + 'px'
      const rect = dialog.getBoundingClientRect()
      return [rect.x + rect.width/2 - globalThis.innerWidth/2, rect.y + rect.height/2 - globalThis.innerHeight/2,
        pin.right - portrait.right + 1, pin.top - portrait.top - 1, pin.width - initiative.width,
        Math.max(0, initiative.right - pin.left)]
    }, scale)
    assert.ok(errors.every(value => Math.abs(value) < 0.1), JSON.stringify({scale,errors}))
  }
})
