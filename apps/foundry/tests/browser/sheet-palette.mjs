import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import process from 'node:process'
import test from 'node:test'
import {URL} from 'node:url'
import {chromium} from 'playwright'

test('MUTTS sheets and dialogs retain their palette under an unlayered UI theme', async t => {
  const browser = await chromium.launch({executablePath: process.env.MUTTS_CHROMIUM_PATH})
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(`<body class="external-theme">
    <main class="application mutts-actor"><div class="mutts-desk">
      <h1>Character</h1>
      <label class="improvement-check"><input type="checkbox" aria-label="Mark Health"></label>
    </div></main>
    <dialog open class="mutts-prompt"><fieldset class="library-list">
      <input type="checkbox" aria-label="Include Character">
    </fieldset></dialog>
    <input type="checkbox" aria-label="Outside MUTTS"></body>`)

  for (const file of ['build.css', 'sheet-interior.css', 'play-sheet.css', 'sheet-controls.css']) {
    const css = await readFile(new URL('../../public/' + file, import.meta.url), 'utf8')
    await page.addStyleTag({content: `@layer system {${css}}`})
  }
  await page.addStyleTag({content: `
    body.external-theme {--color-scrollbar:lime; --color-scrollbar-track:pink}
    * {scrollbar-color:var(--color-scrollbar) var(--color-scrollbar-track)}
    h1 {font-family:monospace}
    fieldset {margin:16px 0; border:0}
    input[type=checkbox] {color:lime; accent-color:lime; margin:4px; border:0}
    input[type=checkbox]:checked::after {content:"X"; color:white}
  `})

  const palettes = [
    {theme:'light', fill:'rgb(112, 46, 55)', paper:'rgb(255, 252, 246)', panel:'rgb(246, 242, 233)'},
    {theme:'dark', fill:'rgb(240, 177, 179)', paper:'rgb(43, 42, 41)', panel:'rgb(48, 47, 45)'}
  ]
  for (const {theme, fill, paper, panel} of palettes) {
    await page.evaluate(theme => {
      const {document} = globalThis
      for (const element of [document.body, document.querySelector('dialog')]) {
        element.classList.toggle('theme-dark', theme === 'dark')
      }
    }, theme)

    for (const name of ['Mark Health', 'Include Character']) {
      const box = page.getByRole('checkbox', {name})
      await box.uncheck()
      await box.focus()
      await box.press('Space')
      assert.equal(await box.isChecked(), true)
      const style = await box.evaluate(el => {
        const {getComputedStyle} = globalThis
        const css = getComputedStyle(el)
        return {
          fill:css.backgroundColor, tick:getComputedStyle(el,'::after').backgroundColor,
          border:css.borderTopWidth, margin:css.marginTop, focus:css.outlineStyle,
          selection:getComputedStyle(el,'::selection').backgroundColor, scrollbar:css.scrollbarColor
        }
      })
      assert.deepEqual(style, {
        fill, tick:paper, border:'1px', margin:'0px', focus:'solid', selection:fill, scrollbar:fill+' '+panel
      })
    }
    const outside = page.getByLabel('Outside MUTTS')
    assert.equal(await outside.evaluate(el => globalThis.getComputedStyle(el).accentColor), 'rgb(0, 255, 0)')
    assert.match(await page.locator('h1').evaluate(el => globalThis.getComputedStyle(el).fontFamily), /Georgia/)
    assert.equal(await page.locator('fieldset').evaluate(el => globalThis.getComputedStyle(el).marginTop), '8px')
  }
  await page.emulateMedia({forcedColors:'active'})
  const mark = page.getByLabel('Mark Health')
  assert.equal(await mark.evaluate(el => globalThis.getComputedStyle(el).appearance), 'auto')
})
