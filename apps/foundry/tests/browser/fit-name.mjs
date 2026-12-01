import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import process from 'node:process'
import { test } from 'node:test'
import { URL } from 'node:url'
import { chromium } from 'playwright'
import { registerFitName } from '../../src/fit-name.js'

test('Roll names fit independently and wrap in full beside a top-aligned portrait', async t => {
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
      lines: (() => {
        const range = el.ownerDocument.createRange()
        range.selectNodeContents(el)
        return range.getClientRects().length
      })(),
      clipped: el.scrollWidth > el.clientWidth,
    })))
  }
  const [wide] = await atWidth(450)
  assert.equal(wide.size, 23)
  assert.equal(wide.lines, 1)
  const [medium, skill] = await atWidth(300)
  assert.ok(medium.size >= 18 && medium.size < wide.size)
  assert.equal(medium.clipped, false)
  assert.equal(medium.lines, 1)
  assert.equal(skill.size, 16)
  const [narrow] = await atWidth(185)
  assert.equal(narrow.size, 18)
  assert.ok(narrow.lines > 1)
  assert.equal(narrow.clipped, false)
  const header = page.locator('.mc-roll-header')
  const portrait = page.locator('.mc-portrait')
  assert.equal((await header.boundingBox()).y, (await portrait.boundingBox()).y)
  assert.deepEqual((await atWidth(450))[0], wide)
  await page.locator('.mc-skill-name mutts-fit-name').evaluate(el => { el.textContent = 'Reconnaissance'.repeat(6) })
  const [, unbroken] = await atWidth(185)
  assert.ok(unbroken.lines > 1)
  assert.equal(unbroken.clipped, false)
  assert.equal((await header.boundingBox()).y, (await portrait.boundingBox()).y)
})
