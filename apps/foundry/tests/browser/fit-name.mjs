import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { test } from 'node:test'
import { URL } from 'node:url'
import { chromium } from 'playwright'
import { registerFitName } from '../../src/fit-name.js'

test('Roll names fit independently and reveal the full text when space runs out', async t => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  for (const file of ['mutts.css', 'chat.css']) {
    const css = await readFile(new URL('../../public/' + file, import.meta.url), 'utf8')
    await page.addStyleTag({ content: css.replace(/^@import .*$/gm, '') })
  }
  await page.evaluate(registerFitName)
  await page.locator('body').evaluate(body => {
    body.innerHTML = '<article class="mutts-chat"><header class="mc-roll-header"><div><h3 class="mc-roller"><mutts-fit-name>Awakened Girl [E Rank]</mutts-fit-name></h3><div class="mc-skill-name"><mutts-fit-name>Jump Start</mutts-fit-name></div></div><img class="mc-portrait" alt=""></header></article>'
  })
  async function atWidth(width) {
    await page.locator('article').evaluate((card, w) => { card.style.width = w + 'px' }, width)
    await page.evaluate(() => new Promise(done => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))))
    return page.locator('mutts-fit-name').evaluateAll(names => names.map(el => ({
      size: parseFloat(globalThis.getComputedStyle(el).fontSize),
      tip: el.dataset.tooltipText,
      clipped: el.scrollWidth > el.clientWidth,
      tabIndex: el.tabIndex,
    })))
  }
  const [wide] = await atWidth(450)
  assert.equal(wide.size, 23)
  const [medium, skill] = await atWidth(300)
  assert.ok(medium.size >= 18 && medium.size < wide.size)
  assert.equal(medium.clipped, false)
  assert.equal(skill.size, 16)
  const [narrow] = await atWidth(185)
  assert.equal(narrow.size, 18)
  assert.equal(narrow.tip, 'Awakened Girl [E Rank]')
  assert.equal(narrow.tabIndex, 0)
  assert.equal(narrow.clipped, true)
  assert.deepEqual((await atWidth(450))[0], wide)
})
